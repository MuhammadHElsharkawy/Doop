import {
  computed,
  DOCUMENT,
  DestroyRef,
  effect,
  inject,
  Injectable,
  signal,
  untracked,
} from '@angular/core';
import { LocalCalendarService } from '../../../core/clock/local-calendar.service';
import { isLocalDate, toIsoInstant } from '../../../core/clock/local-date';
import { StaleWorkspaceError } from '../../../core/database/workspace-database';
import { createRecordId } from '../../../core/domain/record-id';
import type { Task } from '../../../core/domain/workspace-records';
import { FocusHistoryService } from '../../../core/persistence/focus-history.service';
import { PersistenceService } from '../../../core/persistence/persistence.service';
import type { TaskUpdateSettlement } from '../../../core/persistence/workspace.repository';
import { taskViewKey as viewKey } from '../../../core/preferences/preferences.service';
import {
  countTaskSessions,
  filters,
  isExpectedSessions,
  parseTaskTitle,
  priorities,
  selectOverviewWorkload,
  selectTasks,
  sorts,
  type TaskDraft,
  type TaskFilter,
  type TaskSort,
} from '../domain/task-rules';

import {
  parseDescription,
  sameTaskValue,
  validTaskTags,
} from '../../../core/domain/task-fields';
import type { TaskOrder } from '../../../core/workspace-v6/task-activity';
import { dueFilters, type TaskDueFilter } from '../domain/task-rules';

type View = {
  filter: TaskFilter;
  sort: TaskSort;
  due: TaskDueFilter;
  priority: Task['priority'] | '';
  tag: string;
  search: string;
  pending: boolean;
  completed: boolean;
};

export type TaskDetailField =
  | 'dueDate'
  | 'priority'
  | 'expectedSessions'
  | 'title'
  | 'description'
  | 'tags';

function validDetailValue(
  field: TaskDetailField,
  value: Task[TaskDetailField],
): boolean {
  switch (field) {
    case 'description':
      return (
        value === null ||
        (typeof value === 'string' && parseDescription(value) === value)
      );
    case 'tags':
      return validTaskTags(value);
    case 'title':
      return typeof value === 'string' && parseTaskTitle(value) === value;
    case 'dueDate':
      return value === null || isLocalDate(value);
    case 'priority':
      return priorities.some((priority) => priority === value);
    case 'expectedSessions':
      return (
        (value === null || typeof value === 'number') &&
        isExpectedSessions(value)
      );
  }
}

type DetailResult =
  | { kind: 'committed'; task: Task }
  | { kind: 'conflict' | 'missing' | 'workspace' };

class DetailFieldConflict extends DOMException {
  constructor(readonly current: Task) {
    super('Task detail field changed', 'ConstraintError');
  }
}

@Injectable({ providedIn: 'root' })
export class TasksService {
  private readonly persistence = inject(PersistenceService);
  private readonly repository = this.persistence.repositories.tasks;
  private readonly document = inject(DOCUMENT);
  private readonly records = signal<Task[]>([]);
  private readonly orders = signal<TaskOrder[]>([]);
  private readonly history = inject(FocusHistoryService);
  private readonly state = signal<'loading' | 'ready' | 'error'>('loading');
  private readonly running = signal(false);
  private readonly viewError = signal(false);
  private readonly viewState = signal(this.readView());
  private loadId = 0;
  private loadedGeneration: number | null = null;
  private readonly rowGenerations = new WeakMap<Task, number>();
  private readonly taskChanges =
    typeof BroadcastChannel === 'undefined'
      ? undefined
      : this.persistence.workspaceChannel('tasks');
  private refreshQueued = false;

  readonly status = this.state.asReadonly();
  readonly busy = this.running.asReadonly();
  readonly replacementRevision = this.persistence.replacementRevision;
  readonly today = inject(LocalCalendarService).today;
  readonly view = this.viewState.asReadonly();
  readonly viewStorageError = this.viewError.asReadonly();
  readonly visible = computed(() => {
    const view = this.view();
    const today = this.today();
    const selected = selectTasks(this.records(), today, view.filter, view.sort);
    if (view.sort === 'manual') {
      const positions = new Map(
        this.orders().flatMap(({ ids }) =>
          ids.map((id, index) => [id, index] as const),
        ),
      );
      selected.sort(
        (a, b) =>
          (positions.get(a.id) ?? Number.MAX_SAFE_INTEGER) -
          (positions.get(b.id) ?? Number.MAX_SAFE_INTEGER),
      );
    }
    return selected.filter(
      (task) =>
        (!view.priority || task.priority === view.priority) &&
        (!view.tag || task.tags?.includes(view.tag)) &&
        (view.due === 'any' ||
          (view.due === 'undated'
            ? task.dueDate === null
            : task.dueDate !== null &&
              (view.due === 'today'
                ? task.dueDate === today
                : view.due === 'upcoming'
                  ? task.dueDate > today
                  : task.dueDate < today))),
    );
  });

  readonly tags = computed(() =>
    [...new Set(this.records().flatMap((task) => task.tags ?? []))].sort(),
  );
  readonly canMove = computed(() => {
    const view = this.view();
    return (
      view.sort === 'manual' &&
      view.filter !== 'overdue' &&
      view.due === 'any' &&
      !view.priority &&
      !view.tag &&
      !view.search.trim()
    );
  });

  async move(task: Task, delta: number): Promise<void> {
    if (!this.canMove()) return;
    const ids = this.visible()
      .filter((row) => row.status === task.status)
      .map((row) => row.id);
    try {
      await this.mutate(async (generation) => {
        await this.repository.move(
          task.status,
          this.orders().find(({ group }) => group === task.status)?.revision,
          ids,
          task.id,
          delta,
          generation,
        );
        await this.load();
      }, this.generationFor(task));
    } catch (error) {
      await this.load();
      throw error;
    }
  }
  private readonly workload = computed(() =>
    selectOverviewWorkload(this.records(), this.today()),
  );
  readonly overview = computed(() => this.workload().pending);
  readonly available = this.records.asReadonly();
  readonly overviewTotals = computed(() =>
    this.status() === 'ready' ? this.workload().totals : null,
  );
  readonly counts = computed(() => {
    const total = this.records().length;
    const completed = this.records().filter(
      (task) => task.status === 'completed',
    ).length;
    return { total, completed, pending: total - completed };
  });
  readonly sessionCounts = computed(() => {
    const sessions = this.history.sessions();
    return sessions === null ? null : countTaskSessions(sessions);
  });

  constructor() {
    effect(() => {
      if (!this.persistence.replacementRevision()) return;
      untracked(() => {
        this.viewState.set(this.readView());
        this.state.set('loading');
        void this.load();
      });
    });
    effect(() => {
      if (this.persistence.status() === 'ready' && this.state() === 'error') {
        untracked(() => void this.load());
      }
    });
    const onVisible = () => {
      if (this.document.visibilityState === 'visible') this.refreshTasks();
    };
    if (this.taskChanges)
      this.taskChanges.onmessage = () => this.refreshTasks();
    this.document.addEventListener('visibilitychange', onVisible);
    this.document.defaultView?.addEventListener('pageshow', onVisible);
    inject(DestroyRef).onDestroy(() => {
      this.document.removeEventListener('visibilitychange', onVisible);
      this.document.defaultView?.removeEventListener('pageshow', onVisible);
      this.taskChanges?.close();
    });
    void this.load();
  }

  private refreshTasks(): void {
    if (this.busy()) this.refreshQueued = true;
    else if (this.state() === 'ready') void this.load();
  }

  async retry(): Promise<void> {
    if (this.busy()) return;
    await this.persistence.retry();
    await Promise.all([this.load(), this.history.refresh()]);
  }

  private async load(): Promise<void> {
    const request = ++this.loadId;
    if (this.state() !== 'ready') this.state.set('loading');
    try {
      const { generation } = await this.persistence.refreshMetadata();
      const { rows: tasks, orders } = await this.repository.listForTasks();
      if (request !== this.loadId) return;
      this.loadedGeneration = generation;
      for (const task of tasks) this.rowGenerations.set(task, generation);
      this.records.set(tasks);
      this.orders.set(orders);
      this.state.set('ready');
    } catch {
      if (request === this.loadId) this.state.set('error');
    }
  }

  setFilter(value: string): void {
    const filter = filters.find((choice) => choice === value);
    if (filter) this.saveView({ ...this.view(), filter });
  }

  setSort(value: string): void {
    const sort = sorts.find((choice) => choice === value);
    if (sort) this.saveView({ ...this.view(), sort });
  }

  setDue(value: string): void {
    const due = dueFilters.find((filter) => filter === value);
    if (due) this.saveView({ ...this.view(), due });
  }

  setPriority(value: string): void {
    const priority = priorities.find((item) => item === value) ?? '';
    this.saveView({ ...this.view(), priority });
  }

  setTag(tag: string): void {
    this.saveView({ ...this.view(), tag });
  }
  setSearch(search: string): void {
    this.saveView({ ...this.view(), search });
  }

  setGroup(group: Task['status'], open: boolean): void {
    if (this.view()[group] !== open)
      this.saveView({ ...this.view(), [group]: open });
  }

  private saveView(view: View): void {
    this.viewState.set(view);
    try {
      const storage = this.document.defaultView?.localStorage;
      if (!storage) throw new Error('Storage unavailable');
      storage.setItem(viewKey, JSON.stringify(view));
      this.viewError.set(false);
    } catch {
      this.viewError.set(true);
    }
  }

  private readView(): View {
    const defaults: View = {
      filter: 'all',
      sort: 'dueDate',
      due: 'any',
      priority: '',
      tag: '',
      search: '',
      pending: true,
      completed: true,
    };
    try {
      const raw = this.document.defaultView?.localStorage.getItem(viewKey);
      if (!raw) return defaults;
      const value: unknown = JSON.parse(raw);
      if (typeof value !== 'object' || value === null) return defaults;
      return {
        ...defaults,
        due:
          'due' in value
            ? (dueFilters.find((item) => item === value.due) ?? defaults.due)
            : defaults.due,
        priority:
          'priority' in value
            ? (priorities.find((item) => item === value.priority) ?? '')
            : '',
        tag: 'tag' in value && typeof value.tag === 'string' ? value.tag : '',
        search:
          'search' in value && typeof value.search === 'string'
            ? value.search
            : '',
        pending: !('pending' in value) || value.pending !== false,
        completed: !('completed' in value) || value.completed !== false,
        filter:
          'filter' in value
            ? (filters.find((choice) => choice === value.filter) ??
              defaults.filter)
            : defaults.filter,
        sort:
          'sort' in value
            ? (sorts.find((choice) => choice === value.sort) ?? defaults.sort)
            : defaults.sort,
      };
    } catch {
      this.viewError.set(true);
      return defaults;
    }
  }

  generationFor(task?: Task | null): number | null {
    return task
      ? (this.rowGenerations.get(task) ?? null)
      : this.loadedGeneration;
  }

  async create(
    draft: TaskDraft,
    id: string,
    generation: number | null,
  ): Promise<void> {
    await this.mutate(async (epoch) => {
      const now = toIsoInstant(new Date());
      const task: Task = {
        ...draft,
        id,
        status: 'pending',
        createdAt: now,
        updatedAt: now,
        completedAt: null,
        deletedAt: null,
      };
      await this.repository.add(task, epoch);
      await this.load();
    }, generation);
  }

  async edit(
    original: Task,
    draft: TaskDraft,
    expected: number | null,
  ): Promise<void> {
    await this.mutate(async (generation) => {
      const saved = await this.repository.update(
        original.id,
        (current) =>
          current.updatedAt !== original.updatedAt ||
          current.title !== original.title ||
          current.dueDate !== original.dueDate ||
          current.priority !== original.priority ||
          current.expectedSessions !== original.expectedSessions ||
          !sameTaskValue(current.description, original.description) ||
          !sameTaskValue(current.tags, original.tags)
            ? undefined
            : {
                ...current,
                ...draft,
                updatedAt: toIsoInstant(new Date()),
              },
        'edit',
        generation,
      );
      if (!saved) throw new Error('Task no longer exists');
      this.replaceRow(saved, generation);
    }, expected);
  }

  async saveDetailField<K extends TaskDetailField>(
    original: Task,
    field: K,
    value: Task[K],
    expected: number,
    settle?: TaskUpdateSettlement,
  ): Promise<DetailResult> {
    if (!validDetailValue(field, value))
      throw new Error('Invalid task detail value');
    try {
      return await this.mutate(async (generation) => {
        const saved = await this.repository.update(
          original.id,
          (current) => {
            if (current.createdAt !== original.createdAt)
              throw new DetailFieldConflict(current);
            if (sameTaskValue(current[field], value)) return current;
            if (!sameTaskValue(current[field], original[field]))
              throw new DetailFieldConflict(current);
            return {
              ...current,
              [field]: value,
              updatedAt: toIsoInstant(new Date()),
            };
          },
          'edit',
          generation,
          settle,
        );
        if (!saved) {
          this.records.update((tasks) =>
            tasks.filter((task) => task.id !== original.id),
          );
          return { kind: 'missing' };
        }
        this.replaceRow(saved, generation);
        return { kind: 'committed', task: saved };
      }, expected);
    } catch (error) {
      if (error instanceof StaleWorkspaceError) return { kind: 'workspace' };
      if (error instanceof DetailFieldConflict) {
        if (this.loadedGeneration === expected)
          this.replaceRow(error.current, expected);
        return { kind: 'conflict' };
      }
      throw error;
    }
  }

  taskDrafts(
    Repository: Parameters<PersistenceService['repositories']['taskDrafts']>[0],
  ) {
    return this.persistence.repositories.taskDrafts(Repository);
  }

  changeCompletion(
    task: Task,
    complete: boolean,
    expected?: Task,
  ): Promise<Task | undefined> {
    return this.mutate(async (generation) => {
      let changed = false;
      const saved = await this.repository.update(
        task.id,
        (current) => {
          if (current.status === (complete ? 'completed' : 'pending'))
            return current;
          const baseline = expected ?? task;
          if (
            current.createdAt !== baseline.createdAt ||
            current.updatedAt !== baseline.updatedAt ||
            current.completedAt !== baseline.completedAt
          )
            return undefined;
          const now = toIsoInstant(
            new Date(Math.max(Date.now(), Date.parse(current.updatedAt) + 1)),
          );
          changed = true;
          return {
            ...current,
            status: complete ? 'completed' : 'pending',
            completedAt: complete ? now : null,
            updatedAt: now,
          };
        },
        expected ? 'undo' : complete ? 'complete' : 'reopen',
        generation,
      );
      if (saved && changed) {
        this.rowGenerations.set(saved, generation);
        await this.load();
      }
      if (!saved && !expected) throw new Error('Task no longer exists');
      return changed ? saved : undefined;
    }, this.generationFor(task));
  }

  remove(task: Task): Promise<Task> {
    return this.mutate(async (generation) => {
      const deleted = await this.repository.deleteForUndo(
        task.id,
        toIsoInstant(new Date()),
        generation,
        task,
      );
      if (!deleted) throw new Error('Task no longer exists');
      this.rowGenerations.set(deleted, generation);
      await this.load();
      return deleted;
    }, this.generationFor(task));
  }

  undoDelete(task: Task): Promise<Task | undefined> {
    return this.mutate(async (generation) => {
      const restored = await this.repository.undoDelete(
        task,
        toIsoInstant(new Date()),
        generation,
      );
      if (restored) await this.load();
      return restored;
    }, this.generationFor(task));
  }

  private replaceRow(saved: Task, generation: number): void {
    this.rowGenerations.set(saved, generation);
    this.records.update((current) =>
      current.some((task) => task.id === saved.id)
        ? current.map((task) => (task.id === saved.id ? saved : task))
        : [...current, saved],
    );
  }

  private async mutate<T>(
    operation: (generation: number) => Promise<T>,
    generation: number | null,
  ): Promise<T> {
    if (generation === null || this.busy() || this.state() !== 'ready')
      throw new Error('Task storage is not ready');
    ++this.loadId;
    this.running.set(true);
    try {
      const result = await operation(generation);
      this.taskChanges?.postMessage('changed');
      return result;
    } finally {
      this.running.set(false);
      if (this.refreshQueued) {
        this.refreshQueued = false;
        this.refreshTasks();
      }
    }
  }

  newId(): string {
    return createRecordId();
  }
}
