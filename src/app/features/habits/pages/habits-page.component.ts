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
import { IconComponent } from '../../../shared/ui/icon.component';
import { Title } from '@angular/platform-browser';
import { RouterLink, RouterOutlet } from '@angular/router';
import {
  addCalendarDays,
  isLocalDate,
  type LocalDate,
} from '../../../core/clock/local-date';
import { scheduleOn, weekdayOf } from '../../../core/domain/habit-history';
import type { HabitSchedule } from '../../../core/domain/workspace-records';
import { LocalizationService } from '../../../core/localization/localization.service';
import { FocusTimerService } from '../../focus/application/focus-timer.service';
import {
  HabitsService,
  type HabitHistory,
} from '../application/habits.service';
import {
  consistency,
  orderedWeekdays,
  periodStart,
  weekdayNames,
} from '../domain/habit-rules';
import { HabitLifecycleComponent } from '../ui/habit-lifecycle.component';
import { HabitEditorComponent } from '../ui/habit-editor.component';
import { HabitLoadStateComponent } from '../ui/habit-load-state.component';
import { TodayHabitsComponent } from '../ui/today-habits.component';

@Component({
  selector: 'app-habits-page',
  imports: [
    IconComponent,
    RouterLink,
    RouterOutlet,
    HabitLifecycleComponent,
    HabitEditorComponent,
    TodayHabitsComponent,
    HabitLoadStateComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: [
    './habits-page.component.css',
    '../../../shared/ui/record-create-action.css',
  ],
  templateUrl: './habits-page.component.html',
})
export class HabitsPageComponent {
  protected readonly habits = inject(HabitsService);
  protected readonly locale = inject(LocalizationService);
  protected readonly text = this.locale.habits;
  protected readonly tab = signal<'today' | 'library'>('today');
  protected readonly filter = signal('active');
  protected readonly tabs = ['today', 'library'] as const;

  protected readonly detailsOpen = signal(false);
  private readonly document = inject(DOCUMENT);
  private readonly listHeading =
    viewChild.required<ElementRef<HTMLElement>>('listHeading');
  private originId: string | undefined;
  private listScroll = 0;

  protected rememberOrigin(event: MouseEvent, id: string): void {
    if (
      event.button ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey ||
      event.altKey
    )
      return;
    this.originId = id;
    this.listScroll = this.document.defaultView?.scrollY ?? 0;
  }

  protected openDetails(): void {
    this.detailsOpen.set(true);
    afterNextRender(() => this.document.defaultView?.scrollTo(0, 0), {
      injector: this.injector,
    });
  }

  protected closeDetails(): void {
    this.detailsOpen.set(false);
    afterNextRender(
      () => {
        const heading = this.listHeading().nativeElement;
        if (!heading.isConnected || this.detailsOpen()) return;
        const origin = Array.from(
          this.document.querySelectorAll<HTMLAnchorElement>(
            '[data-habit-origin]',
          ),
        ).find(
          (link) =>
            link.dataset['habitOrigin'] === this.originId &&
            link.getClientRects().length,
        );
        this.document.defaultView?.scrollTo(0, this.listScroll);
        (origin ?? heading).focus({ preventScroll: true });
      },
      { injector: this.injector },
    );
  }

  protected readonly selected = signal<LocalDate | null>(null);
  protected readonly date = computed(
    () => this.selected() ?? this.habits.today(),
  );
  private readonly timer = inject(FocusTimerService);
  private readonly stripLabel = computed(
    () =>
      new Intl.DateTimeFormat(this.locale.language(), {
        dateStyle: 'full',
        timeZone: 'UTC',
        calendar: 'gregory',
      }),
  );
  private readonly shortWeekday = computed(
    () =>
      new Intl.DateTimeFormat(this.locale.language(), {
        weekday: 'short',
        timeZone: 'UTC',
        calendar: 'gregory',
      }),
  );
  protected readonly previousWeek = computed(() => this.offsetDate(-7));
  protected readonly nextWeek = computed(() => this.offsetDate(7));
  protected readonly weekDates = computed(() => {
    const date = this.date();
    const today = this.habits.today();
    const weekStart = this.timer.settings().weekStartsOn ?? 6;
    const offset = (weekdayOf(date) - weekStart + 7) % 7;
    const days = Array.from({ length: 7 }, (_, index) => {
      const candidate = this.offsetDate(index - offset);
      if (!candidate) return null;
      const rows =
        this.habits.status() === 'ready' && candidate <= today
          ? this.habits.scheduledOn(candidate)
          : null;
      const state =
        candidate > today
          ? 'futureDate'
          : !rows
            ? 'unknownDate'
            : !rows.length
              ? 'rest'
              : rows.every((row) => row.done)
                ? 'allDone'
                : 'incomplete';
      const display = new Date(candidate);
      return {
        date: candidate,
        state,
        weekday: this.shortWeekday().format(display),
        number: this.number(display.getUTCDate()),
        label: this.stripLabel().format(display) + ' · ' + this.text()[state],
      };
    });
    let nextDone = -1;
    const links = days.map(() => false);
    // Join complete dates across rest only, within this visible week.
    for (let index = days.length - 1; index >= 0; index--) {
      const state = days[index]?.state;
      if (state === 'allDone') {
        if (nextDone >= 0) links.fill(true, index, nextDone);
        nextDone = index;
      } else if (state !== 'rest') nextDone = -1;
    }
    return days.map((day, index) => day && { ...day, link: links[index] });
  });

  private offsetDate(days: number): LocalDate | null {
    try {
      return addCalendarDays(this.date(), days);
    } catch {
      return null;
    }
  }

  protected selectDate(value: string | null): void {
    if (value === null || isLocalDate(value))
      this.selected.set(value === this.habits.today() ? null : value);
  }

  protected pickDate(input: HTMLInputElement): void {
    if (isLocalDate(input.value)) this.selectDate(input.value);
    else input.value = this.date();
  }

  protected dateKey(event: KeyboardEvent, strip: HTMLElement): void {
    const controls = Array.from(strip.querySelectorAll('button'));
    const index = controls.findIndex((button) => button === event.target);
    const direction = this.locale.language() === 'ar' ? -1 : 1;
    const next =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? controls.length - 1
          : event.key === 'ArrowRight'
            ? index + direction
            : event.key === 'ArrowLeft'
              ? index - direction
              : null;
    if (next === null) return;
    event.preventDefault();
    controls[next]?.focus();
  }

  protected tabKey(
    event: KeyboardEvent,
    index: number,
    list: HTMLElement,
  ): void {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? 1 : 1 - index;
    this.tab.set(this.tabs[next]);
    list.querySelectorAll<HTMLButtonElement>('button')[next]?.focus();
  }

  protected menuKey(
    event: KeyboardEvent,
    panel: HTMLElement,
    trigger: HTMLElement,
  ): void {
    const buttons = Array.from(panel.querySelectorAll('button'));
    const index = buttons.findIndex((button) => button === event.target);
    if (event.key === 'Escape' || event.key === 'Tab') {
      panel.hidePopover();
      trigger.focus();
      if (event.key === 'Escape') event.preventDefault();
      return;
    }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const next =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? buttons.length - 1
          : (index + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) %
            buttons.length;
    buttons[next]?.focus();
  }

  protected openMenu(panel: HTMLElement, trigger: HTMLElement): void {
    if (panel.matches(':popover-open')) {
      panel.hidePopover();
      return;
    }
    panel.showPopover();
    const bounds = trigger.getBoundingClientRect();
    const left =
      this.locale.language() === 'ar'
        ? bounds.left
        : bounds.right - panel.offsetWidth;
    panel.style.left =
      Math.max(
        4,
        Math.min(
          left,
          document.documentElement.clientWidth - panel.offsetWidth - 4,
        ),
      ) + 'px';
    panel.style.top =
      (bounds.bottom + panel.offsetHeight < window.innerHeight
        ? bounds.bottom
        : Math.max(4, bounds.top - panel.offsetHeight)) + 'px';
    panel.querySelector('button')?.focus();
  }

  protected readonly period = signal('30');
  protected readonly limit = signal(10);
  protected readonly increaseLimit = (limit: number): number => limit + 10;
  protected readonly feedback = signal<'saved' | null>(null);
  private readonly title = inject(Title);
  private readonly injector = inject(Injector);
  private readonly numbers = computed(
    () => new Intl.NumberFormat(this.locale.language()),
  );
  private readonly percent = computed(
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
        timeZone: 'UTC',
        calendar: 'gregory',
      }),
  );
  private readonly dayNames = computed(() =>
    weekdayNames(this.locale.language(), 'long'),
  );
  protected readonly groups = computed(() => [
    {
      key: 'active',
      title: this.text().active,
      empty: this.text().noneActive,
      rows: this.buildRows(this.habits.active()),
    },
    {
      key: 'archived',
      title: this.text().archived,
      empty: this.text().noneArchived,
      rows: this.buildRows(this.habits.archived()),
    },
  ]);

  constructor() {
    effect(() => {
      if (!this.detailsOpen())
        this.title.setTitle(this.locale.text().habits + ' · Doop');
    });
  }

  protected dateLabel(date: LocalDate): string {
    return this.dates().format(new Date(date));
  }

  protected number(value: number): string {
    return this.numbers().format(value);
  }

  private scheduleLabel(schedule: HabitSchedule): string {
    if (schedule.weekdays.length === 7) return this.text().daily;
    const days = orderedWeekdays(this.locale.language())
      .filter((day) => schedule.weekdays.includes(day))
      .map((day) => this.dayNames()[day]);
    return new Intl.ListFormat(this.locale.language(), {
      style: 'short',
    }).format(days);
  }

  private buildRows(history: HabitHistory[]) {
    const today = this.habits.today();
    const period = this.period();
    return history.map((row) => {
      const { habit, completions, schedules } = row;
      const current = scheduleOn(schedules, today);
      const next = schedules.find(
        ({ effectiveFrom, effectiveTo }) =>
          effectiveFrom > today && effectiveTo === null,
      );
      const { eligible, completed } = consistency(
        habit,
        schedules,
        completions,
        today,
        period === 'all' ? habit.startDate : periodStart(today, Number(period)),
      );
      return {
        row,
        current: current && this.scheduleLabel(current),
        upcoming: next && {
          days: this.scheduleLabel(next),
          date: next.effectiveFrom,
          label: this.text().upcoming.replace(
            '{date}',
            this.dateLabel(next.effectiveFrom),
          ),
        },
        rate: eligible ? this.percent().format(completed / eligible) : null,
        occurrences: eligible
          ? this.text()
              .occurrences.replace('{done}', this.number(completed))
              .replace('{total}', this.number(eligible))
          : this.text().noOccurrences,
      };
    });
  }
}
