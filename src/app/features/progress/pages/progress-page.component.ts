import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DOCUMENT,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { TasksService } from '../../tasks/application/tasks.service';
import { FocusTimerService } from '../../focus/application/focus-timer.service';
import { HabitsService } from '../../habits/application/habits.service';
import { Title } from '@angular/platform-browser';
import { LocalCalendarService } from '../../../core/clock/local-calendar.service';
import type { LocalDate } from '../../../core/clock/local-date';
import { focusDurationFormatter } from '../../../core/localization/focus-metric-labels';
import { DurationGoalsService } from '../../../core/persistence/duration-goals.service';
import { IconComponent } from '../../../shared/ui/icon.component';
import { LocalizationService } from '../../../core/localization/localization.service';
import { FocusHistoryService } from '../../../core/persistence/focus-history.service';
import { PersistenceService } from '../../../core/persistence/persistence.service';
import {
  adjacentPeriod,
  buildProgress,
  comparisonRange,
  durationGoalMetrics,
  periods,
  reportPeriod,
  trendPage,
  trendRows,
  type DateRange,
  type Period,
  type ReportRecords,
} from '../domain/progress-report';
import { progressMessages } from './progress-messages';

const chartMetrics = ['time', 'timers', 'completedTasks', 'habitRate'] as const;

@Component({
  selector: 'app-progress-page',
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './progress-page.component.html',
  styleUrl: './progress-page.component.css',
  host: {
    '(window:focus)': 'refresh()',
    '(document:visibilitychange)': 'foreground()',
  },
})
export class ProgressPageComponent {
  protected readonly locale = inject(LocalizationService);
  private readonly title = inject(Title);
  private readonly persistence = inject(PersistenceService);
  private readonly history = inject(FocusHistoryService);
  private readonly document = inject(DOCUMENT);
  private readonly calendar = inject(LocalCalendarService);
  protected readonly today = this.calendar.today;
  protected readonly text = computed(
    () => progressMessages[this.locale.language()],
  );
  protected readonly periods = periods;
  protected readonly chartMetrics = chartMetrics;
  protected readonly chartDataOpen = signal(false);
  protected readonly chartMetric =
    signal<(typeof chartMetrics)[number]>('time');
  protected readonly goals = inject(DurationGoalsService);
  protected readonly includeDeleted = signal(false);
  protected readonly todayGoal = computed(() => {
    const target = this.goals.today();
    const today = this.history.today();
    if (!target || !today) return this.text().unavailable;
    if (!target.enabled) return this.text().goalDisabled;
    return this.ratioDuration(
      today.verifiedMs / 1000,
      target.targetMinutes * 60,
    );
  });
  protected readonly period = signal<Period>('week');
  protected readonly anchor = signal<LocalDate | null>(null);
  private readonly timer = inject(FocusTimerService);
  protected readonly weekStart = computed(
    () => this.timer.settings().weekStartsOn ?? 6,
  );
  protected readonly custom = signal<DateRange | null>(null);
  protected readonly invalid = signal(false);
  protected readonly page = signal(0);
  protected readonly state = signal<'loading' | 'ready' | 'error'>('loading');
  private readonly records = signal<ReportRecords | null>(null);
  protected readonly workspaceUnavailable = computed(() => {
    const status = this.persistence.status();
    return (
      status === 'blocked' ||
      status === 'connection-error' ||
      status === 'migration-error'
    );
  });
  private request = 0;

  protected readonly range = computed(() =>
    reportPeriod(
      this.period(),
      this.today(),
      this.custom()?.from ?? '',
      this.custom()?.through ?? '',
      this.weekStart(),
      this.anchor() ?? this.today(),
    ),
  );
  protected readonly report = computed(() => {
    this.calendar.timeZone();
    const range = this.range();
    const records = this.records();
    return range && records
      ? buildProgress(records, range, this.today(), this.weekStart())
      : null;
  });
  protected readonly goalReport = computed(() => {
    const goals = this.goals.goals();
    const report = this.report();
    const range = this.range();
    return goals && report && range
      ? durationGoalMetrics(goals, report.verifiedMsByDay, range, this.today())
      : null;
  });
  protected readonly visibleHabits = computed(
    () =>
      this.report()?.habits.filter(
        ({ habit }) => this.includeDeleted() || !habit.deletedAt,
      ) ?? [],
  );
  protected readonly visibleRecent = computed(() => {
    const report = this.report();
    if (!report) return [];
    const visible = new Set(this.visibleHabits().map(({ habit }) => habit.id));
    return report.recent.filter(({ habitId }) => visible.has(habitId));
  });
  protected readonly comparison = computed(() => {
    this.calendar.timeZone();
    const range = this.range();
    const records = this.records();
    if (!range || !records) return null;
    const windows = comparisonRange(
      this.period(),
      range,
      this.today(),
      this.weekStart(),
    );
    if (!windows) return null;
    const before = buildProgress(
      records,
      windows.previous,
      this.today(),
      this.weekStart(),
    );
    const after = buildProgress(
      records,
      windows.current,
      this.today(),
      this.weekStart(),
    );
    const focusChange =
      before.focusSeconds &&
      !before.legacyFocusSeconds &&
      !after.legacyFocusSeconds
        ? (after.focusSeconds - before.focusSeconds) / before.focusSeconds
        : null;
    const habitChange =
      before.habitRate !== null &&
      after.habitRate !== null &&
      !before.uncertainHabits &&
      !after.uncertainHabits
        ? 100 * (after.habitRate - before.habitRate)
        : null;
    return {
      ...windows,
      focusChange,
      habitChange,
      tasksChange:
        before.tasksCompleted && !before.missingTasks && !after.missingTasks
          ? (after.tasksCompleted - before.tasksCompleted) /
            before.tasksCompleted
          : null,
      timersChange: before.timers
        ? (after.timers - before.timers) / before.timers
        : null,
      habitPartial: Boolean(before.uncertainHabits || after.uncertainHabits),
    };
  });
  private adjacent(direction: -1 | 1): LocalDate | null {
    const period = this.period();
    const range = this.range();
    if (period === 'custom' || !range) return null;
    const candidate = adjacentPeriod(
      period,
      this.anchor() ?? this.today(),
      this.weekStart(),
      direction,
    );
    return candidate < range.from ||
      (candidate > range.through && candidate <= this.today())
      ? candidate
      : null;
  }

  protected readonly previous = computed(() => this.adjacent(-1));
  protected readonly next = computed(() => this.adjacent(1));
  protected move(direction: -1 | 1): void {
    const target = this.adjacent(direction);
    if (!target) return;
    this.anchor.set(target);
    this.page.set(0);
  }

  protected current(): void {
    this.anchor.set(null);
    this.page.set(0);
  }

  protected changeLabel(
    change: number,
    style: 'decimal' | 'percent' = 'percent',
  ): string {
    return new Intl.NumberFormat(this.locale.language(), {
      style,
      maximumFractionDigits: 1,
      signDisplay: 'exceptZero',
    }).format(change);
  }

  protected trendLabel(value: number): string {
    return (value > 0 ? '↗ ' : value < 0 ? '↘ ' : '') + this.changeLabel(value);
  }

  protected averageDuration(seconds: number): string {
    const minutes = Math.round(seconds / 60);
    return minutes
      ? this.duration()(minutes * 60)
      : new Intl.NumberFormat(this.locale.language(), {
          style: 'unit',
          unit: 'minute',
          unitDisplay: 'short',
        }).format(0);
  }

  protected readonly pageRange = computed(() => {
    const range = this.range();
    return range ? trendPage(range, this.page()) : null;
  });
  protected readonly daily = computed(() => {
    const report = this.report();
    const range = this.pageRange();
    return report && range ? trendRows(report, range) : [];
  });
  protected readonly plot = computed(() => {
    const metric = this.chartMetric();
    const key = {
      time: 'focusSeconds',
      timers: 'timers',
      completedTasks: 'tasksCompleted',
      habitRate: 'habitRate',
    } as const;
    const points = this.daily().map((row) => row[key[metric]]);
    const maximum =
      metric === 'habitRate'
        ? 1
        : Math.max(
            metric === 'time' ? 60 : 1,
            ...points.map((value) => value ?? 0),
          );
    return { points, maximum };
  });

  protected selectMetric(value: string): void {
    const metric = chartMetrics.find((option) => option === value);
    if (metric) this.chartMetric.set(metric);
  }

  protected axisValue(value: number): string {
    const metric = this.chartMetric();
    if (metric === 'habitRate') return this.percentage(value);
    return metric === 'time' ? this.duration()(value) : this.number(value);
  }
  protected readonly duration = computed(() =>
    focusDurationFormatter(this.locale.language()),
  );
  private readonly numbers = computed(
    () => new Intl.NumberFormat(this.locale.language()),
  );
  private readonly rates = computed(
    () =>
      new Intl.NumberFormat(this.locale.language(), {
        style: 'percent',
        maximumFractionDigits: 1,
      }),
  );
  private readonly dates = computed(
    () =>
      new Intl.DateTimeFormat(this.locale.language(), {
        dateStyle: 'medium',
        calendar: 'gregory',
        timeZone: 'UTC',
      }),
  );

  constructor() {
    effect(() => this.title.setTitle(this.locale.text().progress + ' · Doop'));
    const habits = inject(HabitsService);
    const tasks = inject(TasksService);
    effect(() => {
      habits.changes();
      tasks.available();
      this.persistence.replacementRevision();
      this.history.sessions();
      untracked(() => void this.refresh());
    });
    effect(() => {
      if (
        this.persistence.status() === 'ready' &&
        untracked(this.state) === 'error'
      )
        untracked(() => void this.refresh());
    });
  }

  protected foreground(): void {
    if (this.document.visibilityState === 'visible') void this.refresh();
  }

  protected async refresh(): Promise<void> {
    const request = ++this.request;
    if (this.state() !== 'ready') this.state.set('loading');
    try {
      const rows = await this.persistence.repositories.readProgress();
      if (request !== this.request) return;
      this.records.set(rows);
      this.state.set('ready');
    } catch {
      if (request !== this.request) return;
      this.records.set(null);
      this.state.set('error');
    }
  }

  protected async retry(heading: HTMLElement): Promise<void> {
    heading.focus();
    await this.persistence.retry();
    await this.refresh();
  }

  protected choose(value: string): void {
    const period = this.periods.find((option) => option === value);
    if (!period) return;
    this.period.set(period);
    this.current();
    this.page.set(0);
    this.invalid.set(false);
  }

  protected apply(
    event: SubmitEvent,
    from: HTMLInputElement,
    through: HTMLInputElement,
  ): void {
    event.preventDefault();
    const range = reportPeriod(
      'custom',
      this.today(),
      from.value,
      through.value,
    );
    this.invalid.set(range === null);
    if (range) {
      this.custom.set(range);
      this.page.set(0);
    } else if (!from.value || (through.value && from.value > through.value)) {
      from.focus();
    } else {
      through.focus();
    }
  }

  protected number(value: number): string {
    return this.numbers().format(value);
  }
  protected count(value: number | null): string {
    return value === null ? this.text().noRate : this.number(value);
  }
  protected ratioDuration(actual: number, target: number): string {
    return this.text()
      .of.replace('{done}', this.duration()(actual))
      .replace('{total}', this.duration()(target));
  }
  protected date(value: LocalDate): string {
    return this.dates().format(new Date(value + 'T00:00:00Z'));
  }
  protected rate(done: number, total: number | null): string {
    return total ? this.rates().format(done / total) : this.text().noRate;
  }
  protected percentage(value: number | null): string {
    return value === null ? this.text().noRate : this.rates().format(value);
  }

  protected ratio(done: number, total: number): string {
    return this.text()
      .of.replace('{done}', this.number(done))
      .replace('{total}', this.number(total));
  }
}
