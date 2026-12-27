import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  Injector,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import {
  animateCheck,
  animateProgress,
} from '../../../shared/ui/overview-motion';
import { NgTemplateOutlet } from '@angular/common';
import { IconComponent } from '../../../shared/ui/icon.component';
import { OverviewHabitLogComponent } from './overview-habit-log.component';
import { createRecordId } from '../../../core/domain/record-id';
import type { LocalDate } from '../../../core/clock/local-date';
import { LocalizationService } from '../../../core/localization/localization.service';
import { parseHabitQuantity } from '../../../core/workspace-v6/habit-activity';
import {
  HabitsService,
  type ScheduledHabit,
} from '../application/habits.service';

export function weeklyGoalAttained(row: ScheduledHabit): boolean {
  const week = row.weekly;
  return (
    week !== undefined &&
    week !== null &&
    week.target !== null &&
    week.count >= week.target
  );
}

@Component({
  selector: 'app-habit-progress',
  imports: [NgTemplateOutlet, IconComponent, OverviewHabitLogComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (row().rule?.target; as target) {
      @if (compact()) {
        <div class="compact-progress">
          <div class="compact-progress-copy" [class.with-week]="row().weekly">
            <p class="habit-compact-name">
              <bdi>{{ row().habit.name }}</bdi>
            </p>
            <p class="habit-compact-context">
              <bdi dir="ltr"
                >{{ number((row().total?.total ?? 0) / 1000) }}/{{
                  number(target.value / 1000)
                }}</bdi
              >
              {{ target.unit.label }}
              @if (row().weekly) {
                {{ text().overviewToday }}
              }
            </p>
            <ng-container [ngTemplateOutlet]="weekly" />
          </div>
          <button
            #compactTrigger
            class="habit-track"
            type="button"
            aria-haspopup="dialog"
            [attr.aria-label]="text().logProgress + ' · ' + row().habit.name"
            [class.is-complete]="row().done"
            [class.is-attained]="attained()"
            [disabled]="habits.busy()"
            (click)="showLog()"
          >
            @if (row().done || attained()) {
              <span class="habit-track-circle" aria-hidden="true">
                @if (row().done) {
                  <app-icon name="tracking-check" />
                } @else {
                  <app-icon name="tracking-attained" />
                }
              </span>
            }
            <svg
              [class.covered]="row().done || attained()"
              class="measurement-ring"
              viewBox="0 0 24 24"
              aria-hidden="true"
            >
              <circle class="measurement-track" cx="12" cy="12" r="9.25" />
              <circle
                [class.measurement-arc]="
                  fraction() > 0 && !row().done && !attained()
                "
                class="measurement-value"
                [attr.opacity]="fraction() > 0 ? 1 : 0"
                cx="12"
                cy="12"
                r="9"
                pathLength="1"
                [attr.stroke-dasharray]="fraction() + ' 1'"
                transform="rotate(-90 12 12)"
              />
            </svg>
          </button>
        </div>
        @if (entry(); as selected) {
          <app-overview-habit-log
            [row]="selected.row"
            [date]="selected.date"
            [currentDate]="date()"
            (dismissed)="closeLog($event)"
          />
        }
      } @else {
        <p class="task-details">
          <bdi
            >{{ number((row().total?.total ?? 0) / 1000) }} /
            {{ number(target.value / 1000) }} {{ target.unit.label }}</bdi
          >
        </p>
        @if (!readOnly()) {
          <ng-container [ngTemplateOutlet]="logging" />
        }
      }
    }
    @if (!compact() || !row().rule?.target) {
      <ng-container [ngTemplateOutlet]="weekly" />
    }
    @if (invalid()) {
      <p class="task-error" role="alert">{{ text().quantityError }}</p>
    }
    @if (compact()) {
      <p class="sr-only" role="status" aria-atomic="true">
        @if (outcome() === 'progressSaved' && row().rule?.target; as target) {
          {{ text().progressSaved }}
          <bdi>{{ number((row().total?.total ?? 0) / 1000) }}</bdi>
          {{ target.unit.label }}
        }
      </p>
    }
    @if (outcome(); as result) {
      @if (!compact() || result === 'actionError') {
        <p [attr.role]="result === 'actionError' ? 'alert' : 'status'">
          {{ text()[result] }}
        </p>
      }
    }

    <ng-template #weekly>
      @if (row().weekly; as week) {
        <p
          [class.habit-compact-context]="compact()"
          [class.task-details]="!compact()"
        >
          @if (week.target === null) {
            {{ text().weeklyUnavailable }}
          } @else {
            <bdi>{{
              (compact() ? text().overviewWeeklyCount : text().weeklyCount)
                .replace('{done}', number(week.count))
                .replace('{target}', number(week.target))
            }}</bdi>
            @if (attained()) {
              <span [class.sr-only]="compact()" [class.attained]="!compact()">
                <span aria-hidden="true">✓</span
                ><span class="sr-only">{{ text().weeklyAchieved }}</span>
              </span>
            }
          }
        </p>
      }
    </ng-template>

    <ng-template #logging>
      @if (mode(); as operation) {
        <form
          class="task-field"
          (submit)="save($event, amount.value, operation === 'add')"
        >
          <label
            >{{ text().amount }}
            <input
              #amount
              inputmode="decimal"
              [value]="amountText()"
              (input)="amountText.set(amount.value)"
              [attr.aria-invalid]="invalid()"
            />
          </label>
          <div class="flex flex-wrap gap-2">
            <button
              class="task-button task-primary"
              type="submit"
              [disabled]="habits.busy()"
            >
              {{ operation === 'add' ? text().addProgress : text().editTotal }}
            </button>
            <button class="task-button" type="button" (click)="mode.set(null)">
              {{ text().cancel }}
            </button>
          </div>
        </form>
      } @else {
        <div class="flex flex-wrap gap-2">
          <button
            class="task-button"
            type="button"
            [disabled]="habits.busy()"
            (click)="open('add')"
          >
            {{ text().addProgress }}
          </button>
          <button
            class="task-button"
            type="button"
            [disabled]="habits.busy()"
            (click)="open('edit')"
          >
            {{ text().editTotal }}
          </button>
        </div>
      }
    </ng-template>
  `,
  styleUrls: ['./habit-progress.component.css', './habit-tracking-control.css'],
})
export class HabitProgressComponent {
  readonly row = input.required<ScheduledHabit>();
  readonly date = input.required<LocalDate>();
  readonly readOnly = input(false);
  readonly compact = input(false);
  protected readonly entry = signal<{
    row: ScheduledHabit;
    date: LocalDate;
  } | null>(null);
  protected readonly attained = computed(
    () => !this.row().done && weeklyGoalAttained(this.row()),
  );
  protected readonly fraction = computed(() => {
    const target = this.row().rule?.target?.value ?? 1;
    return Math.min(1, (this.row().total?.total ?? 0) / target);
  });
  private readonly injector = inject(Injector);
  private readonly compactTrigger =
    viewChild<ElementRef<HTMLButtonElement>>('compactTrigger');
  private readonly locale = inject(LocalizationService);
  protected readonly habits = inject(HabitsService);
  protected readonly text = this.locale.habits;
  protected readonly mode = signal<'add' | 'edit' | null>(null);
  protected readonly invalid = signal(false);
  protected readonly amountText = signal('');
  protected readonly outcome = signal<'progressSaved' | 'actionError' | null>(
    null,
  );
  private readonly format = computed(
    () =>
      new Intl.NumberFormat(this.locale.language(), {
        maximumFractionDigits: 3,
      }),
  );
  private attempt?: { amount: number; id: string };
  private baseline?: { row: ScheduledHabit; date: LocalDate };

  protected number(value: number) {
    return this.format().format(value);
  }

  private previousFraction = 0;

  protected showLog(): void {
    this.previousFraction = this.fraction();
    this.outcome.set(null);
    this.entry.set({ row: this.row(), date: this.date() });
  }

  protected closeLog(saved: boolean): void {
    this.entry.set(null);
    if (saved) this.outcome.set('progressSaved');
    afterNextRender(
      () => {
        const trigger = this.compactTrigger()?.nativeElement;
        if (!trigger) return;
        trigger.focus({ preventScroll: true });
        if (saved) {
          animateProgress(trigger, this.previousFraction, this.fraction());
          if (this.row().done || this.attained()) animateCheck(trigger);
        }
      },
      {
        injector: this.injector,
      },
    );
  }

  protected open(mode: 'add' | 'edit') {
    this.baseline = { row: this.row(), date: this.date() };
    this.attempt = undefined;
    this.amountText.set(
      mode === 'edit' ? String((this.row().total?.total ?? 0) / 1000) : '',
    );
    this.invalid.set(false);
    this.outcome.set(null);
    this.mode.set(mode);
  }

  protected async save(event: SubmitEvent, input: string, add: boolean) {
    event.preventDefault();
    const amount = parseHabitQuantity(input);
    this.invalid.set(amount === undefined || (add && amount === 0));
    if (
      this.invalid() ||
      amount === undefined ||
      !this.baseline ||
      this.habits.busy()
    )
      return;
    try {
      if (this.baseline.date !== this.date())
        throw new Error('Selected date changed');
      if (this.attempt?.amount !== amount)
        this.attempt = { amount, id: createRecordId() };
      await this.habits.log(
        this.baseline.row,
        this.date(),
        amount,
        add,
        this.attempt.id,
      );
      this.mode.set(null);
      this.outcome.set('progressSaved');
    } catch {
      this.baseline = { row: this.row(), date: this.date() };
      this.outcome.set('actionError');
    }
  }
}
