import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import type { LocalDate } from '../../../core/clock/local-date';
import { createRecordId } from '../../../core/domain/record-id';
import { LocalizationService } from '../../../core/localization/localization.service';
import { parseHabitQuantity } from '../../../core/workspace-v6/habit-activity';
import { quantity } from '../../../core/workspace-v6/quantity';
import { IconComponent } from '../../../shared/ui/icon.component';
import {
  HabitsService,
  type ScheduledHabit,
} from '../application/habits.service';

const messages = {
  en: {
    quick: 'Quick add',
    add: 'Add',
    reached: 'Target reached',
    more: 'You can still add more {unit}.',
    corrected: 'Corrected total',
    replace: 'This replaces the saved total for this date.',
    update: 'Update total',
    positive: 'Enter an amount greater than zero.',
  },
  ar: {
    quick: 'إضافة سريعة',
    add: 'إضافة',
    reached: 'تم بلوغ الهدف',
    more: 'لا يزال بإمكانك إضافة المزيد من {unit}.',
    corrected: 'الإجمالي المصحح',
    replace: 'سيحل هذا الرقم محل الإجمالي المحفوظ لهذا التاريخ.',
    update: 'تحديث الإجمالي',
    positive: 'أدخل كمية أكبر من صفر.',
  },
};

@Component({
  selector: 'app-overview-habit-log',
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './overview-habit-log.component.html',
  styleUrls: [
    '../../../shared/ui/dialog.component.css',
    './overview-habit-log.component.css',
  ],
})
export class OverviewHabitLogComponent implements AfterViewInit {
  readonly row = input.required<ScheduledHabit>();
  readonly date = input.required<LocalDate>();
  readonly currentDate = input.required<LocalDate>();
  readonly dismissed = output<boolean>();
  private readonly dialog =
    viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private readonly field =
    viewChild.required<ElementRef<HTMLInputElement>>('field');
  private readonly editButton =
    viewChild<ElementRef<HTMLButtonElement>>('editButton');
  private readonly injector = inject(Injector);
  protected readonly locale = inject(LocalizationService);
  protected readonly habits = inject(HabitsService);
  protected readonly copy = computed(() => messages[this.locale.language()]);
  protected readonly text = this.locale.habits;
  protected readonly editing = signal(false);
  protected readonly saving = signal(false);
  protected readonly error = signal('');
  protected readonly draft = signal('');
  protected readonly total = computed(() => this.row().total?.total ?? 0);
  protected readonly target = computed(() => this.row().rule?.target);
  protected readonly reached = computed(
    () => this.total() >= (this.target()?.value ?? Infinity),
  );
  protected readonly day = computed(() =>
    new Intl.DateTimeFormat(this.locale.language(), {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
      timeZone: 'UTC',
    }).format(new Date(this.date() + 'T00:00:00Z')),
  );
  protected readonly quick = computed(() => {
    const remaining = (this.target()?.value ?? 0) - this.total();
    if (remaining <= 0) return [];
    // Quantities are stored in thousandths. Keep whole-unit targets integral.
    const step = remaining % 1000 === 0 ? 1000 : 1;
    const half = Math.round(remaining / (2 * step)) * step;
    return [...new Set([Math.min(1000, remaining), half, remaining])].sort(
      (a, b) => a - b,
    );
  });
  private readonly formatter = computed(
    () =>
      new Intl.NumberFormat(this.locale.language(), {
        maximumFractionDigits: 3,
        useGrouping: false,
      }),
  );
  private attempt?: { amount: number; add: boolean; id: string };

  ngAfterViewInit(): void {
    this.dialog().nativeElement.showModal();
  }

  protected number(value: number): string {
    return this.formatter().format(value / 1000);
  }

  protected switchView(edit: boolean): void {
    if (this.saving()) return;
    this.error.set('');
    this.editing.set(edit);
    afterNextRender(
      () => {
        if (edit) {
          const input = this.field().nativeElement;
          input.focus();
          input.select();
        } else {
          this.editButton()?.nativeElement.focus();
        }
      },
      { injector: this.injector },
    );
  }

  protected close(event?: Event): void {
    event?.preventDefault();
    if (!this.saving()) this.dialog().nativeElement.close();
  }

  protected async save(event: Event, raw: string): Promise<void> {
    event.preventDefault();
    if (this.saving() || this.habits.busy()) return;
    const add = !this.editing();
    const amount = parseHabitQuantity(raw);
    if (
      amount === undefined ||
      (add && !quantity(this.total() + amount)) ||
      (add && amount === 0)
    ) {
      this.error.set(
        add && amount === 0 ? this.copy().positive : this.text().quantityError,
      );
      this.field().nativeElement.focus();
      return;
    }
    this.saving.set(true);
    this.error.set('');
    try {
      if (this.date() !== this.currentDate())
        throw new Error('Selected date changed');
      if (this.attempt?.amount !== amount || this.attempt.add !== add)
        this.attempt = { amount, add, id: createRecordId() };
      await this.habits.log(
        this.row(),
        this.date(),
        amount,
        add,
        this.attempt.id,
      );
      this.dialog().nativeElement.close('saved');
    } catch {
      this.error.set(this.text().actionError);
      this.saving.set(false);
    }
  }
}
