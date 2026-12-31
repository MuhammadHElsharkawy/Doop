import type { TaskDetailsComponent } from './task-details.component';
import {
  collapseTask,
  revealRow,
  animateReceipt,
} from '../../../shared/ui/overview-motion';
import { injectTaskText } from '../ui/task-messages';
import {
  type AnimationCallbackEvent,
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  DOCUMENT,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  Injector,
  signal,
  viewChild,
} from '@angular/core';
import { IconComponent } from '../../../shared/ui/icon.component';
import { Title } from '@angular/platform-browser';
import { Router, RouterOutlet, Scroll } from '@angular/router';
import type { Task } from '../../../core/domain/workspace-records';
import { LocalizationService } from '../../../core/localization/localization.service';
import { DialogComponent } from '../../../shared/ui/dialog.component';
import { TasksService } from '../application/tasks.service';
import {
  dateGroups,
  filters,
  sorts,
  taskGroup,
  type TaskGroup,
} from '../domain/task-rules';
import { TaskEditorComponent } from '../ui/task-editor.component';
import { TaskListComponent } from '../ui/task-list.component';
import { TaskLoadStateComponent } from '../ui/task-load-state.component';

@Component({
  selector: 'app-tasks-page',
  imports: [
    IconComponent,
    DialogComponent,
    TaskEditorComponent,
    TaskListComponent,
    TaskLoadStateComponent,
    RouterOutlet,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(window:scroll)': 'dismissTools()',
    '(window:resize)': 'dismissTools()',
  },
  templateUrl: './tasks-page.component.html',
  styleUrls: [
    '../../../shared/ui/record-create-action.css',
    './tasks-page.component.css',
  ],
})
export class TasksPageComponent {
  protected readonly tasks = inject(TasksService);
  protected readonly locale = inject(LocalizationService);
  protected readonly text = injectTaskText();
  protected readonly tools = ['filter', 'sort'] as const;
  protected showOptions(event: Event, panel: HTMLElement): void {
    event.preventDefault();
    if (!panel.matches(':popover-open')) panel.showPopover();
    this.focusSelection(panel);
  }

  protected placePanel(
    event: Event,
    panel: HTMLElement,
    trigger: HTMLButtonElement,
  ): void {
    if ((event as ToggleEvent).newState !== 'open') return;
    panel.scrollTop = 0;
    const bounds = trigger.getBoundingClientRect();
    const viewport = this.document.documentElement;
    const rtl = trigger.matches(':dir(rtl)');
    const end = rtl ? bounds.left : viewport.clientWidth - bounds.right;
    const below = viewport.clientHeight - bounds.bottom;
    const above = below < 320 && bounds.top > below;
    panel.style.setProperty('--tool-end', Math.max(12, end) + 'px');
    panel.style.setProperty(
      '--tool-anchor',
      (above ? viewport.clientHeight - bounds.top : bounds.bottom) + 8 + 'px',
    );
    panel.style.setProperty(
      '--tool-space',
      Math.max(0, (above ? bounds.top : below) - 20) + 'px',
    );
    panel.classList.toggle('above', above);
  }

  protected focusSelection(panel: HTMLElement): void {
    if (
      !panel.matches(':popover-open') ||
      panel.contains(this.document.activeElement)
    )
      return;
    for (const entry of panel.querySelectorAll<HTMLButtonElement>(
      '[role="menuitemradio"]',
    )) {
      const checked = entry.getAttribute('aria-checked') === 'true';
      entry.tabIndex = checked ? 0 : -1;
      if (checked) entry.focus({ preventScroll: true });
    }
  }

  protected onPanelBlur(
    event: FocusEvent,
    panel: HTMLElement,
    trigger: HTMLButtonElement,
  ): void {
    const next = event.relatedTarget;
    if (
      next instanceof HTMLElement &&
      next !== trigger &&
      !panel.contains(next) &&
      panel.matches(':popover-open')
    )
      panel.hidePopover();
  }

  protected choose(
    tool: 'filter' | 'sort',
    value: string,
    panel: HTMLElement,
    trigger: HTMLButtonElement,
  ): void {
    if (tool === 'filter') this.tasks.setFilter(value);
    else this.tasks.setSort(value);
    panel.hidePopover();
    trigger.focus({ preventScroll: true });
  }

  protected navigate(
    event: KeyboardEvent,
    panel: HTMLElement,
    trigger: HTMLButtonElement,
  ): void {
    if (event.key === 'Escape') {
      event.preventDefault();
      panel.hidePopover();
      trigger.focus({ preventScroll: true });
      return;
    }
    const items = Array.from(
      panel.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]'),
    );
    const i = items.indexOf(event.target as HTMLButtonElement);
    if (i < 0) return;
    const last = items.length - 1;
    const next: Partial<Record<string, number>> = {
      Home: 0,
      End: last,
      ArrowUp: i === 0 ? last : i - 1,
      ArrowDown: i === last ? 0 : i + 1,
    };
    const index = next[event.key];
    if (index === undefined) return;
    event.preventDefault();
    items[i].tabIndex = -1;
    items[index].tabIndex = 0;
    items[index].focus();
  }

  protected dismissTools(): void {
    this.listContext()
      .nativeElement.querySelector<HTMLElement>('.task-options:popover-open')
      ?.hidePopover();
  }

  protected readonly filters = filters;
  protected readonly sorts = sorts;
  protected readonly moveError = signal(false);
  protected readonly numbers = computed(
    () => new Intl.NumberFormat(this.locale.language()),
  );
  protected readonly search = computed(() => this.tasks.view().search);
  protected readonly groups = computed<readonly TaskGroup[]>(() =>
    this.tasks.view().sort === 'manual'
      ? ['pending', 'completed']
      : [...dateGroups, 'completed'],
  );
  protected readonly expanded = this.tasks.view;
  protected readonly grouped = computed(() => {
    const query = this.search()
      .trim()
      .normalize()
      .toLocaleLowerCase(this.locale.language());
    const grouped: Record<TaskGroup, Task[]> = {
      overdue: [],
      today: [],
      upcoming: [],
      undated: [],
      pending: [],
      completed: [],
    };
    const today = this.tasks.today();
    const sort = this.tasks.view().sort;
    for (const task of this.tasks.visible()) {
      if (
        !query ||
        task.title
          .normalize()
          .toLocaleLowerCase(this.locale.language())
          .includes(query)
      )
        grouped[taskGroup(task, today, sort)].push(task);
    }
    return grouped;
  });
  protected readonly hasRows = computed(() =>
    this.groups().some((group) => this.grouped()[group].length),
  );
  protected readonly undoable = signal<{
    task: Task;
    kind: 'delete' | 'complete';
  } | null>(null);
  private readonly undoButton =
    viewChild<ElementRef<HTMLButtonElement>>('undoButton');
  protected readonly removing = signal<Task | null>(null);
  protected readonly deleting = signal(false);
  protected readonly deleteError = signal(false);
  protected readonly actionError = signal(false);
  protected readonly failedToggle = signal<{
    task: Task;
    trigger: HTMLElement;
  } | null>(null);
  protected readonly detailsOpen = signal(false);
  protected readonly feedback = signal<
    | 'saved'
    | 'deleted'
    | 'marked'
    | 'reopened'
    | 'undoDone'
    | 'deleteUndone'
    | 'undoUnavailable'
    | 'deleteUndoUnavailable'
    | null
  >(null);
  private readonly title = inject(Title);
  private readonly document = inject(DOCUMENT);
  private readonly injector = inject(Injector);
  private readonly addButton =
    viewChild.required<ElementRef<HTMLButtonElement>>('addButton');
  private readonly listContext =
    viewChild.required<ElementRef<HTMLElement>>('listContext');
  private restoreScroll = 0;
  private capturedScroll = false;
  private returningToList = false;
  private originTaskId: string | undefined;

  constructor() {
    effect(() => this.title.setTitle(this.locale.text().tasks + ' · Doop'));
    const scroll = inject(Router).events.subscribe((event) => {
      if (!(event instanceof Scroll) || !this.returningToList) return;
      this.returningToList = false;
      this.document.defaultView?.requestAnimationFrame(() => {
        if (!this.detailsOpen())
          this.document.defaultView?.scrollTo(0, this.restoreScroll);
      });
    });
    inject(DestroyRef).onDestroy(() => scroll.unsubscribe());
  }

  protected rememberOrigin(taskId: string): void {
    this.originTaskId = taskId;
    this.restoreScroll = this.document.defaultView?.scrollY ?? 0;
    this.capturedScroll = true;
  }

  protected detailsOpened(): void {
    this.returningToList = false;
    if (!this.capturedScroll)
      this.restoreScroll = this.document.defaultView?.scrollY ?? 0;
    this.capturedScroll = false;
    this.detailsOpen.set(true);
  }

  protected detailsClosed(
    details: TaskDetailsComponent,
    editor: TaskEditorComponent,
    confirmation: DialogComponent,
    cancel: HTMLButtonElement,
  ): void {
    const action = details.requestedAction;
    const id = details.taskId();
    this.returningToList = true;
    this.detailsOpen.set(false);
    afterNextRender(
      () => {
        if (this.detailsOpen()) return;
        const list = this.listContext().nativeElement;
        const origin = Array.from(
          list.querySelectorAll<HTMLAnchorElement>(
            'details[open] a[data-task-id]',
          ),
        ).find((link) => link.dataset['taskId'] === this.originTaskId);
        this.document.defaultView?.scrollTo(0, this.restoreScroll);
        const trigger = origin ?? list;
        trigger.focus({ preventScroll: true });
        const task =
          action &&
          this.tasks.available().find((row) => row.id === id && !row.deletedAt);
        if (task && action === 'edit') editor.open(trigger, task);
        if (task && action === 'delete')
          this.askDelete(task, trigger, confirmation, cancel);
      },
      { injector: this.injector },
    );
  }

  // Only a confirmed write arms row motion. A disappearing group owns its last row.
  private departure?: HTMLElement;
  private leaving?: Animation;
  protected readonly animateReceipt = animateReceipt;

  protected leaveRow(event: AnimationCallbackEvent): void {
    const target = event.target as HTMLElement;
    if (!this.departure || !target.contains(this.departure)) {
      event.animationComplete();
      return;
    }
    this.departure = undefined;
    // A task may already have a new row in the other status group.
    target.setAttribute('aria-hidden', 'true');
    this.leaving = collapseTask(event);
  }

  private reveal(id: string): void {
    afterNextRender(
      () => {
        if (!this.detailsOpen())
          revealRow(this.listContext().nativeElement, 'task', id);
      },
      { injector: this.injector },
    );
  }

  protected async toggle(task: Task, trigger: HTMLElement): Promise<void> {
    const complete = task.status === 'pending';
    this.failedToggle.set(null);
    this.actionError.set(false);
    try {
      const changed = await this.tasks.changeCompletion(task, complete);
      if (changed) {
        this.leaving?.finish();
        this.departure = trigger.closest('li') ?? undefined;
        this.reveal(changed.id);
        this.undoable.set(
          complete ? { task: changed, kind: 'complete' } : null,
        );
        this.feedback.set(complete ? 'marked' : 'reopened');
        if (complete) {
          this.focusAfterChange(undefined, true);
          return;
        }
      }
    } catch {
      this.failedToggle.set({ task, trigger });
      this.actionError.set(true);
    }
    this.focusAfterChange(trigger);
  }

  protected toggleGroup(event: MouseEvent, group: TaskGroup): void {
    // Native toggle fires asynchronously and can be lost on immediate reload.
    event.preventDefault();
    this.tasks.setGroup(group, !this.expanded()[group]);
  }

  protected readonly moveNotice = signal('');
  protected async moveTask(task: Task, delta: number): Promise<void> {
    if (this.tasks.busy() || !this.tasks.canMove()) return;
    const rows = this.grouped().pending;
    const source = rows.indexOf(task);
    const target = source + delta;
    if (source < 0 || !rows[target]) return;
    const focused = this.document.activeElement;
    this.moveError.set(false);
    this.moveNotice.set('');
    try {
      await this.tasks.move(task, delta);
      this.moveNotice.set(
        task.title +
          ' · ' +
          this.text().position +
          ' ' +
          this.numbers().format(target + 1) +
          ' / ' +
          this.numbers().format(rows.length),
      );
    } catch {
      this.moveError.set(true);
    }
    afterNextRender(
      () => {
        const handle = Array.from(
          this.listContext().nativeElement.querySelectorAll<HTMLButtonElement>(
            '[data-reorder]',
          ),
        ).find((button) => button.dataset['reorder'] === task.id);
        if (
          handle &&
          (this.document.activeElement === this.document.body ||
            this.document.activeElement === focused ||
            this.document.activeElement === handle)
        ) {
          handle.focus({ preventScroll: true });
          handle.scrollIntoView({ block: 'nearest' });
        }
      },
      { injector: this.injector },
    );
  }

  protected async undo(): Promise<void> {
    const operation = this.undoable();
    if (!operation || this.tasks.busy()) return;
    this.failedToggle.set(null);
    this.actionError.set(false);
    try {
      const restored =
        operation.kind === 'delete'
          ? await this.tasks.undoDelete(operation.task)
          : await this.tasks.changeCompletion(
              operation.task,
              false,
              operation.task,
            );
      this.leaving?.finish();
      if (restored) this.reveal(restored.id);
      this.undoable.set(null);
      this.feedback.set(
        operation.kind === 'delete'
          ? restored
            ? 'deleteUndone'
            : 'deleteUndoUnavailable'
          : restored
            ? 'undoDone'
            : 'undoUnavailable',
      );
      this.focusAfterChange(undefined, false, restored?.id);
    } catch {
      this.actionError.set(true);
      this.focusAfterChange(undefined, true);
    }
  }

  protected askDelete(
    task: Task,
    trigger: HTMLElement,
    dialog: DialogComponent,
    cancel: HTMLElement,
  ): void {
    this.removing.set(task);
    this.deleteError.set(false);
    dialog.open(trigger);
    cancel.focus();
  }

  protected deleteClosed(): void {
    const deleted = this.removing();
    this.removing.set(null);
    // A modal dialog makes the Undo control inert until its closing transition finishes.
    const operation = this.undoable();
    if (operation?.kind === 'delete' && operation.task.id === deleted?.id)
      this.focusAfterChange(undefined, true);
  }

  protected async confirmDelete(dialog: DialogComponent): Promise<void> {
    const task = this.removing();
    if (!task || this.deleting()) return;
    this.failedToggle.set(null);
    this.deleting.set(true);
    this.deleteError.set(false);
    this.actionError.set(false);
    try {
      const deleted = await this.tasks.remove(task);
      this.undoable.set({ task: deleted, kind: 'delete' });
      dialog.close();
      this.feedback.set('deleted');
    } catch {
      this.deleteError.set(true);
    } finally {
      this.deleting.set(false);
    }
  }

  protected onSaved(id: string): void {
    this.failedToggle.set(null);
    this.reveal(id);
    this.actionError.set(false);
    if (!this.undoable()) this.feedback.set('saved');
  }

  private focusAfterChange(
    trigger?: HTMLElement,
    preferUndo = false,
    taskId?: string,
  ): void {
    afterNextRender(
      () => {
        if (this.detailsOpen()) return;
        const restored = taskId
          ? Array.from(
              this.listContext().nativeElement.querySelectorAll<HTMLAnchorElement>(
                'details[open] a[data-task-id]',
              ),
            ).find((link) => link.dataset['taskId'] === taskId)
          : undefined;
        (
          restored ??
          (preferUndo ? this.undoButton()?.nativeElement : undefined) ??
          (trigger?.isConnected ? trigger : this.addButton().nativeElement)
        ).focus();
      },
      { injector: this.injector },
    );
  }
}
