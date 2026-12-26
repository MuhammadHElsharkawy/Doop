import { Location } from '@angular/common';
import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  DOCUMENT,
  effect,
  ElementRef,
  inject,
  Injector,
  signal,
  viewChild,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { Title } from '@angular/platform-browser';
import { ActivatedRoute, Router } from '@angular/router';
import {
  addCalendarDays,
  type LocalDate,
} from '../../../core/clock/local-date';
import { scheduleOn, weekdayOf } from '../../../core/domain/habit-history';
import { LocalizationService } from '../../../core/localization/localization.service';
import { IconComponent } from '../../../shared/ui/icon.component';
import { FocusTimerService } from '../../focus/application/focus-timer.service';
import {
  HabitsService,
  type ScheduledHabit,
} from '../application/habits.service';
import {
  historyDay,
  monthDate,
  monthDays,
} from '../domain/binary-habit-history';
import { weekdayNames } from '../domain/habit-rules';
import { HabitEditorComponent } from '../ui/habit-editor.component';
import { HabitLifecycleComponent } from '../ui/habit-lifecycle.component';
import { HabitLoadStateComponent } from '../ui/habit-load-state.component';
import { habitDetailsMessages } from './habit-details-messages';

import { HabitProgressComponent } from '../ui/habit-progress.component';
import { habitStatistics } from '../domain/habit-statistics';
import { habitRuleOn } from '../../../core/workspace-v6/habit-activity';

@Component({
  selector: 'app-habit-details',
  imports: [
    HabitProgressComponent,
    IconComponent,
    HabitLoadStateComponent,
    HabitEditorComponent,
    HabitLifecycleComponent,
  ],
  templateUrl: './habit-details.component.html',
  styleUrl: './habit-details.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class HabitDetailsComponent {
  protected readonly habits = inject(HabitsService);
  private readonly locale = inject(LocalizationService);
  protected readonly text = computed(() => ({
    ...this.locale.habits(),
    ...habitDetailsMessages[this.locale.language()],
  }));
  private readonly document = inject(DOCUMENT);
  private readonly location = inject(Location);
  private readonly router = inject(Router);
  private readonly injector = inject(Injector);
  private readonly title = inject(Title);
  private readonly settings = inject(FocusTimerService).settings;
  private readonly params = toSignal(inject(ActivatedRoute).paramMap);
  private readonly id = computed(() => this.params()?.get('habitId') ?? '');
  private readonly heading =
    viewChild.required<ElementRef<HTMLElement>>('heading');
  private readonly calendar = viewChild<ElementRef<HTMLElement>>('calendar');
  private readonly selection = signal<{ id: string; date: LocalDate } | null>(
    null,
  );
  private readonly outcome = signal<{
    id: string;
    day: LocalDate;
    state: 'completedStatus' | 'undoneStatus' | 'actionError';
  } | null>(null);

  protected readonly history = computed(() =>
    this.habits.historyFor(this.id()),
  );
  protected readonly date = computed(() => {
    const selection = this.selection();
    return selection?.id === this.id() ? selection.date : this.habits.today();
  });
  protected readonly statistics = computed(() => {
    const history = this.history();
    return history
      ? habitStatistics(
          history,
          this.habits.today(),
          this.weekStart(),
          (date) => this.habits.day(history, date),
        )
      : null;
  });
  protected readonly occurrence = computed(() => {
    const history = this.history();
    const date = this.date();
    return history && date <= this.habits.today()
      ? this.habits.occurrence(history, date)
      : undefined;
  });
  protected readonly selectedRule = computed(() =>
    habitRuleOn(this.history()?.rules ?? [], this.date()),
  );
  protected readonly retainedTotal = computed(() =>
    this.history()?.totals?.find((total) => total.date === this.date()),
  );
  protected historicalSchedule(): string {
    const rule = this.selectedRule();
    if (!rule) return '';
    if (rule.schedule.kind === 'daily') return this.text().daily;
    if (rule.schedule.kind === 'flexible-weekly') return this.text().flexible;
    const labels = weekdayNames(this.locale.language(), 'long');
    return new Intl.ListFormat(this.locale.language()).format(
      rule.schedule.days.map((day) => labels[day]),
    );
  }

  protected readonly feedback = computed(() => {
    const outcome = this.outcome();
    return outcome?.id === this.id() && outcome.day === this.date()
      ? outcome.state
      : null;
  });
  protected readonly edited = signal(false);
  private readonly weekStart = computed(
    () => this.settings().weekStartsOn ?? 6,
  );
  protected readonly weekdays = computed(() => {
    const names = weekdayNames(this.locale.language(), 'short');
    return Array.from(
      { length: 7 },
      (_, index) => names[(index + this.weekStart()) % 7],
    );
  });
  protected readonly schedule = computed(() => {
    const today = this.habits.today();
    const schedule = scheduleOn(this.history()?.schedules ?? [], today);
    if (!schedule) return this.text().noSchedule;
    if (
      habitRuleOn(this.history()?.rules ?? [], today)?.schedule.kind ===
      'flexible-weekly'
    )
      return this.text().flexible;
    if (schedule.weekdays.length === 7) return this.text().daily;
    const names = weekdayNames(this.locale.language(), 'long');
    const start = this.weekStart();
    const days = [...schedule.weekdays].sort(
      (a, b) => ((a - start + 7) % 7) - ((b - start + 7) % 7),
    );
    return new Intl.ListFormat(this.locale.language(), {
      style: 'short',
    }).format(days.map((day) => names[day]));
  });
  private readonly dayFormat = computed(
    () =>
      new Intl.DateTimeFormat(this.locale.language(), {
        dateStyle: 'full',
        timeZone: 'UTC',
        calendar: 'gregory',
      }),
  );
  private readonly monthFormat = computed(
    () =>
      new Intl.DateTimeFormat(this.locale.language(), {
        month: 'long',
        year: 'numeric',
        timeZone: 'UTC',
        calendar: 'gregory',
      }),
  );
  private readonly number = computed(
    () => new Intl.NumberFormat(this.locale.language()),
  );
  private readonly percent = computed(
    () =>
      new Intl.NumberFormat(this.locale.language(), {
        style: 'percent',
        maximumFractionDigits: 1,
      }),
  );
  protected readonly monthLabel = computed(() =>
    this.monthFormat().format(new Date(this.date())),
  );
  protected readonly previous = computed(() => monthDate(this.date(), -1));
  protected readonly next = computed(() => monthDate(this.date(), 1));
  protected readonly days = computed(() => {
    const history = this.history();
    if (!history) return [];
    const dates = monthDays(this.date());
    const offset = (weekdayOf(dates[0]) - this.weekStart() + 7) % 7;
    const completed = new Set(
      history.completions.map(({ scheduledDate }) => scheduledDate),
    );
    const today = this.habits.today();
    return dates.map((date, index) => ({
      date,
      state: historyDay(
        history,
        date,
        today,
        completed.has(date) || !!this.habits.day(history, date)?.done,
      ),
      column: ((offset + index) % 7) + 1,
      number: this.number().format(Number(date.slice(8))),
    }));
  });
  protected readonly selectedDay = computed(() =>
    this.days().find((day) => day.date === this.date()),
  );

  constructor() {
    effect(() =>
      this.title.setTitle(
        (this.history()?.habit.name ?? this.text().habitDetails) + ' | Doop',
      ),
    );
    effect(() => {
      this.id();
      afterNextRender(
        () => this.heading().nativeElement.focus({ preventScroll: true }),
        { injector: this.injector },
      );
    });
    let previouslyAvailable = false;
    effect(() => {
      if (this.habits.status() !== 'ready') return;
      const available = this.history() !== undefined;
      if (previouslyAvailable && !available) {
        afterNextRender(
          () => {
            if (this.document.activeElement === this.document.body)
              this.heading().nativeElement.focus({ preventScroll: true });
          },
          { injector: this.injector },
        );
      }
      previouslyAvailable = available;
    });
  }

  protected close(): void {
    const state = this.location.getState();
    if (
      state &&
      typeof state === 'object' &&
      'fromHabits' in state &&
      state.fromHabits === true
    ) {
      this.location.back();
    } else {
      void this.router.navigate(['/habits'], { replaceUrl: true });
    }
  }

  protected dateLabel(date: LocalDate): string {
    return this.dayFormat().format(new Date(date));
  }

  protected metric(value: number | null): string {
    return value === null
      ? this.text().historyUnavailable
      : this.number().format(value);
  }

  protected rate(completed: number, total: number): string {
    return total
      ? this.percent().format(completed / total)
      : this.text().historyUnavailable;
  }

  protected select(date: LocalDate | null, focus = false): void {
    if (!date) return;
    this.selection.set({ id: this.id(), date });
    if (focus)
      afterNextRender(
        () => {
          this.calendar()
            ?.nativeElement.querySelector<HTMLButtonElement>(
              'button[aria-pressed="true"]',
            )
            ?.focus();
        },
        { injector: this.injector },
      );
  }

  protected calendarKey(event: KeyboardEvent): void {
    const date = this.date();
    const direction = this.locale.language() === 'ar' ? -1 : 1;
    const offset = (weekdayOf(date) - this.weekStart() + 7) % 7;
    const shifts: Record<string, number> = {
      ArrowLeft: -direction,
      ArrowRight: direction,
      ArrowUp: -7,
      ArrowDown: 7,
      Home: -offset,
      End: 6 - offset,
    };
    if (event.key === 'PageUp' || event.key === 'PageDown') {
      event.preventDefault();
      this.select(
        monthDate(
          date,
          (event.key === 'PageUp' ? -1 : 1) * (event.shiftKey ? 12 : 1),
        ),
        true,
      );
      return;
    }
    const shift = shifts[event.key];
    if (typeof shift !== 'number') return;
    event.preventDefault();
    try {
      this.select(addCalendarDays(date, shift), true);
    } catch {
      // At the bounds of the supported calendar, retain the current selection.
    }
  }

  protected async toggle(
    occurrence: ScheduledHabit,
    day: LocalDate,
  ): Promise<void> {
    if (this.habits.busy()) return;
    const id = occurrence.habit.id;
    this.outcome.set(null);
    try {
      await this.habits.toggle(occurrence, day, false);
      this.outcome.set({
        id,
        day,
        state: occurrence.completion ? 'undoneStatus' : 'completedStatus',
      });
    } catch {
      this.outcome.set({ id, day, state: 'actionError' });
    }
  }
}
