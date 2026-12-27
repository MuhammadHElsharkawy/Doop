import { injectTaskText } from '../tasks/ui/task-messages';
import {
  afterNextRender,
  type AnimationCallbackEvent,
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
import { Title } from '@angular/platform-browser';
import { Router, RouterLink, Scroll } from '@angular/router';
import type { LocalDate } from '../../core/clock/local-date';
import { LocalCalendarService } from '../../core/clock/local-calendar.service';
import type { Task } from '../../core/domain/workspace-records';
import { focusDurationFormatter } from '../../core/localization/focus-metric-labels';
import { LocalizationService } from '../../core/localization/localization.service';
import { FocusHistoryService } from '../../core/persistence/focus-history.service';
import { DurationGoalsService } from '../../core/persistence/duration-goals.service';
import { IconComponent } from '../../shared/ui/icon.component';
import {
  animateReceipt,
  collapseTask,
  revealRow,
} from '../../shared/ui/overview-motion';
import { SuccessToastComponent } from '../../shared/ui/success-toast.component';
import { HabitsService } from '../habits/application/habits.service';
import { HabitEditorComponent } from '../habits/ui/habit-editor.component';
import { TodayHabitsComponent } from '../habits/ui/today-habits.component';
import { TasksService } from '../tasks/application/tasks.service';
import { TaskEditorComponent } from '../tasks/ui/task-editor.component';
import { isOverdue } from '../tasks/domain/task-rules';
import { TaskLoadStateComponent } from '../tasks/ui/task-load-state.component';
import { overviewMessages } from './overview-messages';

// Count only time during which Undo is available without hover or keyboard focus.
class UndoCountdown {
  private timer?: ReturnType<typeof setTimeout>;
  private remaining = 0;
  private deadline = 0;

  constructor(private readonly expire: () => void) {}

  start(): void {
    this.stop();
    this.remaining = 4000;
    this.pause(false);
  }

  pause(paused: boolean): void {
    if (paused && this.timer !== undefined) {
      this.remaining = Math.max(1, this.deadline - performance.now());
      clearTimeout(this.timer);
      this.timer = undefined;
    } else if (!paused && this.timer === undefined && this.remaining > 0) {
      this.deadline = performance.now() + this.remaining;
      this.timer = setTimeout(() => {
        this.stop();
        this.expire();
      }, this.remaining);
    }
  }

  stop(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
    this.remaining = 0;
  }
}

@Component({
  selector: 'app-overview-page',
  imports: [
    RouterLink,
    TaskEditorComponent,
    TaskLoadStateComponent,
    HabitEditorComponent,
    TodayHabitsComponent,
    IconComponent,
    SuccessToastComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './overview-page.component.html',
  styleUrl: './overview-page.component.css',
})
export class OverviewPageComponent {
  protected readonly tasks = inject(TasksService);
  protected readonly habits = inject(HabitsService);
  protected readonly focus = inject(FocusHistoryService);
  protected readonly goals = inject(DurationGoalsService);
  protected readonly calendar = inject(LocalCalendarService);
  protected readonly toast = viewChild.required(SuccessToastComponent);
  protected readonly locale = inject(LocalizationService);
  protected readonly text = injectTaskText();
  protected readonly copy = computed(
    () => overviewMessages[this.locale.language()],
  );
  protected readonly greeting = computed(() => {
    const hour = this.calendar.hour();
    return this.copy()[
      hour < 12 ? 'morning' : hour < 18 ? 'afternoon' : 'evening'
    ];
  });
  private readonly dateFormat = computed(
    () =>
      new Intl.DateTimeFormat(this.locale.language(), {
        dateStyle: 'full',
        calendar: 'gregory',
        timeZone: 'UTC',
      }),
  );
  protected readonly dateLabel = computed(() =>
    this.dateFormat().format(new Date(this.calendar.today() + 'T00:00:00Z')),
  );
  private readonly formatDuration = computed(() =>
    focusDurationFormatter(this.locale.language()),
  );
  private readonly formatCompactDuration = computed(() => {
    const language = this.locale.language();
    const compact = focusDurationFormatter(language, 'narrow');
    const minutes = new Intl.NumberFormat(language, {
      style: 'unit',
      unit: 'minute',
      unitDisplay: 'short',
    });
    return (seconds: number) => {
      const duration =
        seconds < 3600 && seconds % 60 === 0
          ? minutes.format(seconds / 60)
          : compact(seconds);
      return duration.replace(/(\p{N})\s+(?=\p{L})/gu, '$1\u00a0');
    };
  });
  protected readonly focusMetric = computed(() => {
    const today = this.focus.today();
    if (!today) return null;
    const goal = this.goals.today();
    const compact = this.formatCompactDuration();
    const spoken = this.formatDuration();
    const duration = compact(today.seconds);
    const description = spoken(today.seconds);
    if (!goal?.enabled) return { duration, description, target: null };

    const verified = today.verifiedMs / 1000;
    const target = goal.targetMinutes * 60;
    const copy = this.copy();
    const includesUnverifiedTime = verified !== today.seconds;
    const suffix = includesUnverifiedTime
      ? copy.focusWithGoal
      : copy.focusRatio;
    const progress = copy.goalProgress
      .replace('{actual}', spoken(verified))
      .replace('{target}', spoken(target));
    return {
      duration,
      target: {
        text: suffix.replace('{target}', compact(target)),
        separate: includesUnverifiedTime,
      },
      description: includesUnverifiedTime
        ? description + '. ' + progress
        : progress,
    };
  });
  private readonly numbers = computed(
    () => new Intl.NumberFormat(this.locale.language()),
  );
  protected readonly loadingSummary = computed(
    () =>
      this.tasks.status() === 'loading' ||
      this.habits.status() === 'loading' ||
      this.focus.status() === 'loading',
  );
  private readonly shortDate = computed(
    () =>
      new Intl.DateTimeFormat(this.locale.language(), {
        month: 'short',
        day: 'numeric',
        calendar: 'gregory',
        timeZone: 'UTC',
      }),
  );
  protected readonly isOverdue = isOverdue;
  protected readonly retryingFocus = signal(false);
  protected readonly undoTask = signal<Task | undefined>(undefined);
  protected readonly feedback = signal<'marked' | 'undoUnavailable' | null>(
    null,
  );
  protected readonly failed = signal(false);
  protected readonly animateReceipt = animateReceipt;
  protected readonly announcement = signal<'marked' | 'undoDone' | null>(null);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly countdown = new UndoCountdown(() => this.clearReceipt());
  private hovered = false;
  private undoFocused = false;
  private completedRow?: HTMLElement;
  private departure?: Animation;
  private readonly title = inject(Title);
  private readonly injector = inject(Injector);
  private readonly tasksHeading =
    viewChild.required<ElementRef<HTMLHeadingElement>>('tasksHeading');
  private readonly tasksScroll =
    viewChild.required<ElementRef<HTMLElement>>('tasksScroll');
  private readonly undoButton =
    viewChild<ElementRef<HTMLButtonElement>>('undoButton');

  private readonly document = inject(DOCUMENT);

  constructor() {
    effect(() => this.title.setTitle(this.locale.text().overview + ' · Doop'));
    const scroll = inject(Router).events.subscribe((event) => {
      const window = this.document.defaultView;
      const origin = window?.history.state?.overviewTaskOrigin as
        { id: string; top: number; panelTop?: number } | undefined;
      if (!(event instanceof Scroll) || !event.position || !window || !origin)
        return;
      window.requestAnimationFrame(() => {
        const heading = this.tasksHeading().nativeElement;
        const row = Array.from(
          heading
            .closest('section')
            ?.querySelectorAll<HTMLAnchorElement>('a[data-task-id]') ?? [],
        ).find((link) => link.dataset['taskId'] === origin.id);
        window.scrollTo(0, origin.top);
        const panel = this.tasksScroll().nativeElement;
        panel.scrollTop = origin.panelTop ?? 0;
        (row ?? heading).focus({ preventScroll: true });
      });
    });
    inject(DestroyRef).onDestroy(() => {
      this.countdown.stop();
      scroll.unsubscribe();
    });
  }

  protected rememberTask(event: MouseEvent, id: string): void {
    if (
      event.button !== 0 ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey ||
      event.altKey
    )
      return;
    const window = this.document.defaultView;
    if (!window) return;
    window.history.replaceState(
      {
        ...window.history.state,
        overviewTaskOrigin: {
          id,
          top: window.scrollY,
          panelTop: this.tasksScroll().nativeElement.scrollTop,
        },
      },
      '',
    );
  }

  protected taskDate(date: LocalDate): string {
    return this.shortDate().format(new Date(date + 'T00:00:00Z'));
  }

  protected ratio(value: { completed: number; total: number }): string {
    const numbers = this.numbers();
    return this.copy()
      .ratio.replace('{completed}', numbers.format(value.completed))
      .replace('{total}', numbers.format(value.total));
  }

  protected async retryFocus(heading: HTMLElement): Promise<void> {
    this.retryingFocus.set(true);
    try {
      await this.focus.retry();
      if (this.focus.status() === 'ready') heading.focus();
    } finally {
      this.retryingFocus.set(false);
    }
  }

  protected hoverReceipt(event: PointerEvent): void {
    if (event.pointerType === 'touch') return;
    this.hovered = event.type === 'pointerenter';
    this.countdown.pause(this.hovered || this.undoFocused);
  }

  protected focusUndo(focused: boolean): void {
    this.undoFocused = focused;
    this.countdown.pause(this.hovered || focused);
  }

  protected leaveTask(event: AnimationCallbackEvent): void {
    if (event.target !== this.completedRow) {
      event.animationComplete();
      return;
    }
    this.departure = collapseTask(event);
    this.completedRow = undefined;
  }

  protected async complete(
    task: Task,
    trigger: HTMLElement,
    keyboard: boolean,
  ): Promise<void> {
    this.toast().dismiss();
    this.announcement.set(null);
    this.failed.set(false);
    try {
      const updated = await this.tasks.changeCompletion(task, true);
      if (updated) {
        this.completedRow = trigger.closest('li') ?? undefined;
        this.undoTask.set(updated);
        this.feedback.set('marked');
        this.announcement.set('marked');
        this.countdown.start();
        this.countdown.pause(this.hovered || this.undoFocused);
      }
      this.focusAfterChange(keyboard && !!updated);
    } catch {
      this.failed.set(true);
      afterNextRender(() => trigger.focus(), { injector: this.injector });
    }
  }

  protected async undo(): Promise<void> {
    const task = this.undoTask();
    if (!task || this.tasks.busy()) return;
    this.toast().dismiss();
    this.countdown.stop();
    this.departure?.finish();
    this.departure = undefined;
    this.failed.set(false);
    try {
      const updated = await this.tasks.changeCompletion(task, false, task);
      this.clearReceipt();
      if (updated) {
        this.announcement.set('undoDone');
        this.reveal('task', updated.id);
      } else {
        this.feedback.set('undoUnavailable');
      }
      this.focusAfterChange(false);
    } catch {
      this.failed.set(true);
      this.focusAfterChange(true);
    }
  }

  protected onSaved(id: string): void {
    this.failed.set(false);
    this.toast().show(this.copy().taskCreated);
    this.reveal('task', id);
  }

  protected onHabitSaved(id: string): void {
    this.toast().show(this.copy().habitCreated);
    this.reveal('habit', id);
  }

  private reveal(kind: 'task' | 'habit', id: string): void {
    afterNextRender(() => revealRow(this.host.nativeElement, kind, id), {
      injector: this.injector,
    });
  }

  private clearReceipt(): void {
    this.undoTask.set(undefined);
    this.feedback.set(null);
    this.announcement.set(null);
    this.hovered = false;
    this.undoFocused = false;
  }

  private focusAfterChange(preferUndo: boolean): void {
    afterNextRender(
      () => {
        const target = preferUndo
          ? this.undoButton()?.nativeElement
          : undefined;
        (target ?? this.tasksHeading().nativeElement).focus({
          preventScroll: true,
        });
      },
      { injector: this.injector },
    );
  }
}
