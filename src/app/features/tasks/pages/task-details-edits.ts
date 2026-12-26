import { computed, DestroyRef, effect, inject, signal } from '@angular/core';
import { isLocalDate } from '../../../core/clock/local-date';
import type { Task } from '../../../core/domain/workspace-records';
import {
  TaskDraftRepository,
  type TaskDraft,
} from '../../../core/persistence/task-title-drafts';
import {
  TasksService,
  type TaskDetailField,
} from '../application/tasks.service';
import {
  parseExpectedSessions,
  parseTaskTitle,
  priorities,
} from '../domain/task-rules';
import { PropertyDraftSession } from './title-draft-session';
import {
  parseDescription,
  parseTags,
  sameTaskValue,
  taskValueInput,
} from '../../../core/domain/task-fields';

type TextDetail = 'description' | 'tags';

const titleDebounceMs = 350;

type Phase =
  | 'idle'
  | 'queued'
  | 'saving'
  | 'saved'
  | 'failed'
  | 'conflict'
  | 'missing'
  | 'workspace';

class TaskFieldEdit<K extends TaskDetailField> {
  private readonly pending = signal<Task[K] | undefined>(undefined);
  private readonly sending = signal<Task[K] | undefined>(undefined);
  private readonly original = signal<{ task: Task; generation: number } | null>(
    null,
  );
  private readonly status = signal<Phase>('idle');
  private readonly badValue = signal(false);
  private readonly rawInput = signal<string | undefined>(undefined);
  private submission = 0;
  readonly session = signal<PropertyDraftSession<K> | undefined>(undefined);
  readonly reviewing = signal(false);

  readonly phase = this.status.asReadonly();
  readonly queued = computed(
    () =>
      this.phase() === 'queued' ||
      (this.phase() === 'saving' && this.pending() !== this.sending()),
  );
  readonly invalid = this.badValue.asReadonly();
  readonly intended = this.pending.asReadonly();
  readonly unconfirmed = this.rawInput.asReadonly();
  readonly opened = computed(() => this.original() !== null);
  readonly dirty = computed(
    () =>
      this.pending() !== undefined ||
      this.invalid() ||
      this.unconfirmed() !== undefined,
  );
  readonly value = computed(() => {
    const pending = this.pending();
    return pending === undefined ? this.original()?.task[this.field] : pending;
  });
  readonly blocked = computed(() => {
    const phase = this.phase();
    return phase === 'conflict' || phase === 'missing' || phase === 'workspace';
  });

  constructor(
    readonly field: K,
    private readonly tasks: TasksService,
    private readonly schedule: () => void,
    private readonly drafts: TaskDraftRepository,
    private readonly parse: (input: string) => Task[K] | undefined,
  ) {
    effect(() => {
      const baseline = this.original();
      const generation = this.tasks.replacementRevision();
      if (
        !baseline ||
        !this.dirty() ||
        this.phase() === 'saving' ||
        this.blocked()
      )
        return;
      if (generation > baseline.generation) {
        this.status.set('workspace');
      } else if (this.tasks.status() === 'ready') {
        const current = this.tasks
          .available()
          .find((task) => task.id === baseline.task.id);
        if (!current) this.status.set('missing');
        else if (
          current.createdAt !== baseline.task.createdAt ||
          (!sameTaskValue(current[this.field], baseline.task[this.field]) &&
            !sameTaskValue(current[this.field], this.pending()))
        )
          this.status.set('conflict');
      }
    });
  }

  open(task: Task, draft?: TaskDraft): boolean {
    if (this.dirty()) return false;
    const generation = this.tasks.generationFor(task);
    if (generation === null) return false;
    this.original.set({ task, generation });
    this.status.set('idle');
    this.session.set(
      new PropertyDraftSession(
        this.tasks,
        this.drafts,
        task,
        generation,
        this.field,
        this.parse,
        draft,
      ),
    );
    this.rawInput.set(draft?.input?.text);
    this.badValue.set(false);
    this.reviewing.set(!!draft);
    return true;
  }

  submit(text: string): void {
    if (
      this.unconfirmed() === undefined &&
      text === taskValueInput(this.value())
    ) {
      this.badValue.set(false);
      return;
    }
    this.stageInput(text, true);
    this.confirm();
  }

  confirm(): void {
    const raw = this.unconfirmed();
    if (raw === undefined || this.blocked()) return;
    const value = this.parse(raw);
    this.badValue.set(value === undefined);
    if (value === undefined) return;
    this.session()?.confirm(raw);
    this.reviewing.set(false);
    this.rawInput.set(undefined);
    this.submission++;
    this.pending.set(value);
    if (this.phase() !== 'saving' && this.phase() !== 'failed') this.enqueue();
  }

  markInvalid(): void {
    this.badValue.set(true);
  }

  stageInput(value: string, keepUnchanged = false): void {
    if (!this.original() || this.blocked()) return;
    const input =
      !keepUnchanged && value === taskValueInput(this.value())
        ? undefined
        : value;
    this.rawInput.set(input);
    this.reviewing.set(false);
    this.badValue.set(false);
    if (input === undefined) this.session()?.cancelInput();
    else this.session()?.stage(input);
  }

  cancelInput(): void {
    this.rawInput.set(undefined);
    this.badValue.set(false);
    this.reviewing.set(false);
    this.session()?.cancelInput();
  }

  retry(): void {
    if (
      this.phase() === 'failed' &&
      !this.session()?.uncertain() &&
      !this.invalid() &&
      this.unconfirmed() === undefined
    )
      this.enqueue();
  }

  reset(): void {
    this.pending.set(undefined);
    this.sending.set(undefined);
    this.rawInput.set(undefined);
    this.badValue.set(false);
    this.reviewing.set(false);
    this.session.set(undefined);
    this.original.set(null);
    this.status.set('idle');
  }

  private enqueue(): void {
    this.status.set('queued');
    this.schedule();
  }

  async commit(
    isCurrent: () => boolean,
    exiting: () => boolean,
  ): Promise<void> {
    const baseline = this.original();
    const value = this.pending();
    const submission = this.submission;
    if (!baseline || value === undefined) return;
    if (sameTaskValue(value, baseline.task[this.field])) {
      this.session()?.unchanged(value);
      this.pending.set(undefined);
      this.status.set('idle');
      return;
    }
    this.status.set('saving');
    this.sending.set(value);
    try {
      const session = this.session();
      if (!session) throw new Error('Draft session is missing');
      const result = await session.save(
        baseline.task,
        value,
        baseline.generation,
        () => isCurrent() && !exiting(),
      );
      if (!isCurrent()) return;
      if (exiting()) this.pending.set(value);
      if (result.kind !== 'committed') {
        this.status.set(result.kind);
        return;
      }
      this.original.set({ ...baseline, task: result.task });
      if (this.submission === submission || exiting())
        this.pending.set(undefined);
      this.status.set(this.pending() === undefined ? 'saved' : 'queued');
    } catch {
      if (!isCurrent()) return;
      if (exiting()) this.pending.set(value);
      this.status.set('failed');
    }
  }
}

export class TaskDetailsEdits {
  readonly date: TaskFieldEdit<'dueDate'>;
  readonly priority: TaskFieldEdit<'priority'>;
  readonly estimate: TaskFieldEdit<'expectedSessions'>;
  readonly title: TaskFieldEdit<'title'>;
  readonly description: TaskFieldEdit<'description'>;
  readonly tags: TaskFieldEdit<'tags'>;
  readonly fields: readonly (
    | TaskFieldEdit<'dueDate'>
    | TaskFieldEdit<'priority'>
    | TaskFieldEdit<'expectedSessions'>
    | TaskFieldEdit<'title'>
    | TaskFieldEdit<'description'>
    | TaskFieldEdit<'tags'>
  )[];

  private readonly navigationPending = signal(false);
  private work?: Promise<void>;
  private releaseNavigation?: (leave: boolean) => void;
  private navigation?: Promise<boolean>;
  private taskId?: string;
  private editVersion = 0;
  private stopAfterCurrent = false;
  private destroyed = false;
  private titleTimer?: number;
  private readonly detailTimers = new Map<TextDetail, number>();
  private readonly composingDetails = new Set<TextDetail>();
  private composingTitle = false;
  private recoveryRequest = 0;
  private readonly drafts: TaskDraftRepository;

  readonly waiting = this.navigationPending.asReadonly();
  readonly recovery = signal<TaskDraft[]>([]);
  readonly recoveryUnavailable = signal(false);
  readonly recoveryError = signal<TaskDetailField | 'list' | null>(null);
  readonly recoveryBusy = signal(false);
  readonly draftDiscarded = signal<TaskDetailField | undefined>(undefined);

  constructor(
    private readonly tasks: TasksService,
    private readonly window: Window | null,
  ) {
    this.drafts = tasks.taskDrafts(TaskDraftRepository);
    const schedule = () => this.save();
    this.date = new TaskFieldEdit(
      'dueDate',
      tasks,
      schedule,
      this.drafts,
      (raw) => (raw === '' ? null : isLocalDate(raw) ? raw : undefined),
    );
    this.priority = new TaskFieldEdit(
      'priority',
      tasks,
      schedule,
      this.drafts,
      (raw) => priorities.find((priority) => priority === raw),
    );
    this.estimate = new TaskFieldEdit(
      'expectedSessions',
      tasks,
      schedule,
      this.drafts,
      parseExpectedSessions,
    );
    this.title = new TaskFieldEdit(
      'title',
      tasks,
      schedule,
      this.drafts,
      parseTaskTitle,
    );
    this.description = new TaskFieldEdit(
      'description',
      tasks,
      schedule,
      this.drafts,
      parseDescription,
    );
    this.tags = new TaskFieldEdit(
      'tags',
      tasks,
      schedule,
      this.drafts,
      parseTags,
    );
    this.fields = [
      this.date,
      this.priority,
      this.estimate,
      this.title,
      this.description,
      this.tags,
    ];
    effect((cleanup) => {
      if (!this.dirty() || !this.window) return;
      const warn = (event: BeforeUnloadEvent) => {
        event.preventDefault();
        event.returnValue = '';
      };
      this.window.addEventListener('beforeunload', warn);
      cleanup(() => this.window?.removeEventListener('beforeunload', warn));
    });
    const refresh = () => {
      if (this.window?.document.visibilityState === 'visible')
        void this.reloadRecovery();
    };
    this.window?.document.addEventListener('visibilitychange', refresh);
    effect(() => {
      if (this.tasks.replacementRevision()) void this.reloadRecovery();
    });
    inject(DestroyRef).onDestroy(() => {
      this.window?.document.removeEventListener('visibilitychange', refresh);
      this.clearTitleTimer();
      this.clearDetails();
      this.destroyed = true;
      this.releaseNavigation?.(false);
    });
  }

  bindTask(id: string | undefined): void {
    if (id === this.taskId) return;
    this.taskId = id;
    this.editVersion++;
    this.work = undefined;
    this.stopAfterCurrent = false;
    this.clearTitleTimer();
    this.clearDetails();
    this.composingTitle = false;
    this.recovery.set([]);
    this.recoveryUnavailable.set(false);
    this.recoveryError.set(null);
    this.recoveryBusy.set(false);
    this.draftDiscarded.set(undefined);
    for (const field of this.fields) field.reset();
    void this.reloadRecovery();
  }

  mayLeave(): Promise<boolean> {
    this.confirmTitle();
    this.confirmText('description');
    this.confirmText('tags');
    if (!this.work) return Promise.resolve(!this.dirty());
    if (this.navigation) return this.navigation;
    this.navigationPending.set(true);
    this.navigation = Promise.race([
      this.work.then(() => !this.dirty()),
      new Promise<boolean>((resolve) => {
        this.releaseNavigation = resolve;
      }),
    ]).finally(() => {
      this.navigation = undefined;
      this.releaseNavigation = undefined;
      this.navigationPending.set(false);
    });
    return this.navigation;
  }

  leaveWhileSaving(): void {
    if (!this.releaseNavigation) return;
    this.stopAfterCurrent = true;
    this.clearTitleTimer();
    this.clearDetails();
    for (const field of this.fields)
      if (field.phase() === 'queued') field.reset();
    this.releaseNavigation(true);
  }

  stageText(field: TextDetail, value: string, composing = false): void {
    const editor = this[field];
    if (this.stopAfterCurrent || this.recoveryBusy() || editor.blocked())
      return;
    this.clearDetailTimer(field);
    if (composing) this.composingDetails.add(field);
    else this.composingDetails.delete(field);
    editor.stageInput(value);
    if (composing || editor.unconfirmed() === undefined) return;
    if (
      (field === 'description' ? parseDescription(value) : parseTags(value)) ===
      undefined
    ) {
      editor.markInvalid();
      return;
    }
    const timer = this.window?.setTimeout(
      () => this.confirmText(field),
      titleDebounceMs,
    );
    if (timer !== undefined) this.detailTimers.set(field, timer);
  }

  confirmText(field: TextDetail, explicit = false): void {
    this.clearDetailTimer(field);
    if (
      !this.composingDetails.has(field) &&
      !this.stopAfterCurrent &&
      !this.recoveryBusy() &&
      (!this[field].reviewing() || explicit)
    )
      this[field].confirm();
  }

  private clearDetailTimer(field: TextDetail): void {
    this.window?.clearTimeout(this.detailTimers.get(field));
    this.detailTimers.delete(field);
  }

  private clearDetails(): void {
    for (const field of this.detailTimers.keys()) this.clearDetailTimer(field);
    this.composingDetails.clear();
  }

  stageTitle(value: string, composing = this.composingTitle): void {
    if (this.stopAfterCurrent || this.recoveryBusy() || this.title.blocked())
      return;
    this.composingTitle = composing;
    this.title.stageInput(value);
    this.clearTitleTimer();
    if (
      this.composingTitle ||
      this.title.blocked() ||
      this.title.unconfirmed() === undefined
    )
      return;
    if (parseTaskTitle(value) === undefined) {
      this.title.markInvalid();
      return;
    }
    this.titleTimer = this.window?.setTimeout(
      () => this.confirmTitle(),
      titleDebounceMs,
    );
  }

  startTitleComposition(): void {
    this.clearTitleTimer();
    this.composingTitle = true;
  }

  finishTitleComposition(value: string): void {
    this.composingTitle = false;
    this.stageTitle(value);
  }

  confirmTitle(explicit = false): void {
    this.clearTitleTimer();
    if (
      this.composingTitle ||
      this.stopAfterCurrent ||
      this.recoveryBusy() ||
      (this.title.reviewing() && !explicit)
    )
      return;
    this.title.confirm();
  }

  cancelTitleInput(): void {
    this.clearTitleTimer();
    this.composingTitle = false;
    this.title.cancelInput();
  }

  openField(field: TaskDetailField, task: Task): boolean {
    if (!this.editor(field).open(task)) return false;
    this.draftDiscarded.set(undefined);
    return true;
  }

  editor(field: TaskDetailField) {
    return this.fields.find((editor) => editor.field === field)!;
  }

  async reloadRecovery(): Promise<void> {
    const taskId = this.taskId;
    const request = ++this.recoveryRequest;
    if (!taskId) return;
    try {
      const result = await this.drafts.list(taskId);
      if (this.destroyed || request !== this.recoveryRequest) return;
      this.recovery.set(
        result.drafts.filter(
          (draft) =>
            draft.id !== this.editor(draft.field).session()?.identity.id,
        ),
      );
      this.recoveryUnavailable.set(result.unavailable);
      this.recoveryError.set(null);
    } catch {
      if (!this.destroyed && request === this.recoveryRequest) {
        this.recovery.set([]);
        this.recoveryError.set('list');
      }
    }
  }

  async restore(draft: TaskDraft, task: Task): Promise<boolean> {
    const editor = this.editor(draft.field);
    if (this.recoveryBusy() || editor.dirty()) return false;
    return this.recoveryAction(draft.field, async (isCurrent) => {
      const claimed = await this.drafts.claim(draft, task[draft.field]);
      const current = this.tasks.available().find((row) => row.id === task.id);
      if (
        !isCurrent() ||
        this.taskId !== task.id ||
        !current ||
        !sameTaskValue(current[draft.field], task[draft.field]) ||
        current.createdAt !== claimed.createdAt ||
        this.tasks.generationFor(current) !== claimed.generation ||
        !editor.open(current, claimed)
      ) {
        throw new Error('Task changed during recovery');
      }
    });
  }

  discardRecovery(draft: TaskDraft): Promise<boolean> {
    return this.recoveryAction(draft.field, async (isCurrent) => {
      await this.drafts.discard(draft, draft.revision);
      if (isCurrent()) this.draftDiscarded.set(draft.field);
    });
  }

  discardField(field: TaskDetailField): Promise<boolean> {
    const editor = this.editor(field);
    if (editor.phase() === 'saving') return Promise.resolve(false);
    return this.recoveryAction(field, async (isCurrent) => {
      if (editor.phase() !== 'workspace') await editor.session()?.discard();
      if (!isCurrent()) return;
      if (field === 'title') {
        this.clearTitleTimer();
        this.composingTitle = false;
      }
      if (field === 'description' || field === 'tags') {
        this.clearDetailTimer(field);
        this.composingDetails.delete(field);
      }
      editor.reset();
    });
  }

  private async recoveryAction(
    field: TaskDetailField,
    operation: (isCurrent: () => boolean) => Promise<void>,
  ): Promise<boolean> {
    if (this.recoveryBusy()) return false;
    const version = this.editVersion;
    const isCurrent = () => !this.destroyed && version === this.editVersion;
    this.recoveryBusy.set(true);
    this.draftDiscarded.set(undefined);
    try {
      await operation(isCurrent);
      if (!isCurrent()) return false;
      await this.reloadRecovery();
      return isCurrent();
    } catch {
      if (isCurrent()) {
        await this.reloadRecovery();
        if (isCurrent()) this.recoveryError.set(field);
      }
      return false;
    } finally {
      if (isCurrent()) this.recoveryBusy.set(false);
    }
  }

  private clearTitleTimer(): void {
    if (this.titleTimer === undefined) return;
    this.window?.clearTimeout(this.titleTimer);
    this.titleTimer = undefined;
  }

  private dirty(): boolean {
    return this.fields.some((field) => field.dirty() && !field.reviewing());
  }

  private save(): void {
    if (this.work || this.stopAfterCurrent) return;
    const version = this.editVersion;
    const isCurrent = () => !this.destroyed && version === this.editVersion;
    this.work = this.flush(isCurrent).finally(() => {
      if (!isCurrent()) return;
      this.work = undefined;
      this.stopAfterCurrent = false;
    });
  }

  private async flush(isCurrent: () => boolean): Promise<void> {
    while (isCurrent() && !this.stopAfterCurrent) {
      const field = this.fields.find((field) => field.phase() === 'queued');
      if (!field) return;
      await field.commit(isCurrent, () => this.stopAfterCurrent);
    }
  }
}
