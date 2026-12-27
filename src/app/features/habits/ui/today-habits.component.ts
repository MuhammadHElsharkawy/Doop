import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  Injector,
  input,
  signal,
} from '@angular/core';
import { animateCheck } from '../../../shared/ui/overview-motion';
import { NgTemplateOutlet } from '@angular/common';
import type { LocalDate } from '../../../core/clock/local-date';
import { LocalizationService } from '../../../core/localization/localization.service';
import {
  HabitsService,
  type ScheduledHabit,
} from '../application/habits.service';
import { HabitLoadStateComponent } from './habit-load-state.component';

import {
  HabitProgressComponent,
  weeklyGoalAttained,
} from './habit-progress.component';
import { IconComponent } from '../../../shared/ui/icon.component';

@Component({
  selector: 'app-today-habits',
  imports: [
    HabitLoadStateComponent,
    HabitProgressComponent,
    IconComponent,
    NgTemplateOutlet,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['./today-habits.component.css', './habit-tracking-control.css'],
  templateUrl: './today-habits.component.html',
})
export class TodayHabitsComponent {
  readonly overview = input(false);
  readonly selected = input<LocalDate | null>(null);
  protected readonly date = computed(
    () => this.selected() ?? this.habits.today(),
  );
  protected readonly future = computed(() => this.date() > this.habits.today());
  protected readonly rows = computed(() =>
    this.selected() === null
      ? this.habits.scheduled()
      : this.habits.scheduledOn(this.date()),
  );
  protected readonly groups = computed(() => {
    const rows = this.rows();
    return [
      { key: 'incomplete', rows: rows.filter((row) => !row.done) },
      { key: 'done', rows: rows.filter((row) => row.done) },
    ] as const;
  });
  private readonly host: ElementRef<HTMLElement> = inject(ElementRef);
  protected readonly habits = inject(HabitsService);
  private readonly locale = inject(LocalizationService);
  private readonly injector = inject(Injector);
  protected readonly text = this.locale.habits;
  protected readonly weeklyAttained = weeklyGoalAttained;
  private readonly outcome = signal<{
    date: LocalDate;
    result: 'completedStatus' | 'undoneStatus' | 'actionError' | 'habitMoved';
  } | null>(null);
  protected readonly feedback = computed(() => {
    const outcome = this.outcome();
    return outcome?.date === this.date() ? outcome.result : null;
  });
  protected readonly completed = computed(
    () => this.rows().filter((row) => row.done).length,
  );
  protected readonly progress = computed(() => {
    const rows = this.rows();
    const numbers = new Intl.NumberFormat(this.locale.language());
    return this.text()
      .progress.replace('{done}', numbers.format(this.completed()))
      .replace('{total}', numbers.format(rows.length));
  });

  protected icon(id: string) {
    return this.habits.historyFor(id)?.icon ?? 'circle';
  }

  protected overviewIcon(id: string) {
    const icon = this.icon(id);
    if (icon === 'book') return 'overview-book';
    if (icon === 'walk') return 'overview-walk';
    return icon;
  }

  protected async move(
    row: ScheduledHabit,
    neighbor: ScheduledHabit,
  ): Promise<void> {
    try {
      await this.habits.move(row.habit, neighbor.habit);
      this.outcome.set({ date: this.date(), result: 'habitMoved' });
    } catch {
      this.outcome.set({ date: this.date(), result: 'actionError' });
    }
  }

  protected async toggle(
    row: ScheduledHabit,
    trigger: HTMLElement,
  ): Promise<void> {
    const date = this.date();
    const previousFocus = trigger.ownerDocument.activeElement;
    this.outcome.set(null);
    let saved = false;
    try {
      await this.habits.toggle(row, date, this.selected() === null);
      saved = true;
      this.outcome.set({
        date,
        result: row.completion ? 'undoneStatus' : 'completedStatus',
      });
    } catch {
      this.outcome.set({ date, result: 'actionError' });
    } finally {
      afterNextRender(
        () => {
          const { activeElement, body } = trigger.ownerDocument;
          if (
            this.date() !== date ||
            (activeElement !== trigger &&
              activeElement !== body &&
              activeElement !== previousFocus)
          )
            return;
          const root = this.host.nativeElement;
          const replacement = Array.from(
            root.querySelectorAll<HTMLButtonElement>('[data-habit-id]'),
          ).find(
            (button) =>
              button.dataset['habitId'] === row.habit.id && !button.disabled,
          );
          if (saved && replacement && this.overview())
            animateCheck(replacement);
          (replacement ?? root.querySelector<HTMLElement>('h2'))?.focus();
        },
        { injector: this.injector },
      );
    }
  }
}
