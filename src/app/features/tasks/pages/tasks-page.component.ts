import { injectTaskText } from '../ui/task-messages';
import {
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
import { dueFilters, filters, priorities, sorts } from '../domain/task-rules';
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
  templateUrl: './tasks-page.component.html',
  styleUrl: '../../../shared/ui/record-create-action.css',
  styles: `
    .task-toolbar {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: end;
      gap: 0.625rem 1rem;
      margin-block: 0.625rem;
    }
    .task-toolbar .task-tools {
      flex: 0 1 22rem;
      max-inline-size: 100%;
      margin: 0;
    }
    .task-search-field {
      flex: 0 1 26.875rem;
      max-inline-size: 100%;
    }
    .task-search-field label {
      position: absolute;
      inline-size: 1px;
      block-size: 1px;
      overflow: hidden;
      clip-path: inset(50%);
    }
    .task-counts {
      display: flex;
      flex-wrap: wrap;
      padding-block: 0.4rem;
      border-block-start: 0;
    }
    .task-counts > div {
      display: flex;
      align-items: baseline;
      gap: 0.375rem;
    }
    .task-counts dd {
      font-size: 0.875rem;
    }
    .task-group summary {
      cursor: pointer;
      padding-block: 0.75rem;
      min-block-size: 2.75rem;
      font-weight: 600;
    }
    .task-search {
      display: flex;
      align-items: center;
      gap: 0.5rem;
    }
    .task-search input {
      min-inline-size: 0;
    }
    @media (width < 48rem) {
      .task-tools select {
        border-color: transparent;
        background-color: transparent;
      }
      .details-open {
        display: none;
      }
    }
  `,
})
export class TasksPageComponent {
  protected readonly tasks = inject(TasksService);
  protected readonly locale = inject(LocalizationService);
  protected readonly text = injectTaskText();
  protected readonly filters = filters;
  protected readonly sorts = sorts;
  protected readonly dueFilters = dueFilters;
  protected readonly priorities = priorities;
  protected readonly moveError = signal(false);
  protected readonly numbers = computed(
    () => new Intl.NumberFormat(this.locale.language()),
  );
  protected readonly search = computed(() => this.tasks.view().search);
  protected readonly groups = ['pending', 'completed'] as const;
  protected readonly expanded = this.tasks.view;
  protected readonly grouped = computed(() => {
    const query = this.search()
      .trim()
      .normalize()
      .toLocaleLowerCase(this.locale.language());
    const grouped: Record<Task['status'], Task[]> = {
      pending: [],
      completed: [],
    };
    for (const task of this.tasks.visible()) {
      if (
        !query ||
        task.title
          .normalize()
          .toLocaleLowerCase(this.locale.language())
          .includes(query)
      )
        grouped[task.status].push(task);
    }
    return grouped;
  });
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
  protected readonly detailsOpen = signal(false);
  protected readonly feedback = signal<
    | 'moved'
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

  protected detailsClosed(): void {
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
        (origin ?? list).focus({ preventScroll: true });
      },
      { injector: this.injector },
    );
  }

  protected async toggle(task: Task, trigger: HTMLElement): Promise<void> {
    const complete = task.status === 'pending';
    this.actionError.set(false);
    try {
      const changed = await this.tasks.changeCompletion(task, complete);
      if (changed) {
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
      this.actionError.set(true);
    }
    this.focusAfterChange(trigger);
  }

  protected setExpanded(group: Task['status'], open: boolean): void {
    this.tasks.setGroup(group, open);
  }

  protected async moveTask(task: Task, delta: number): Promise<void> {
    this.moveError.set(false);
    try {
      await this.tasks.move(task, delta);
      this.feedback.set('moved');
    } catch {
      this.moveError.set(true);
    }
    this.focusAfterChange(undefined, false, task.id);
  }

  protected async undo(): Promise<void> {
    const operation = this.undoable();
    if (!operation || this.tasks.busy()) return;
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

  protected async confirmDelete(dialog: DialogComponent): Promise<void> {
    const task = this.removing();
    if (!task || this.deleting()) return;
    this.deleting.set(true);
    this.deleteError.set(false);
    this.actionError.set(false);
    try {
      const deleted = await this.tasks.remove(task);
      this.undoable.set({ task: deleted, kind: 'delete' });
      dialog.close();
      this.feedback.set('deleted');
      this.focusAfterChange(undefined, true);
    } catch {
      this.deleteError.set(true);
    } finally {
      this.deleting.set(false);
    }
  }

  protected onSaved(): void {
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
