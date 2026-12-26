import { NgTemplateOutlet } from '@angular/common';
import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  Injector,
  input,
  type OnInit,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { isLocalDate, type LocalDate } from '../../../core/clock/local-date';
import {
  weekdays,
  type HabitSchedule,
} from '../../../core/domain/workspace-records';
import { LocalizationService } from '../../../core/localization/localization.service';
import {
  HabitsService,
  type HabitHistory,
} from '../application/habits.service';
import {
  orderedWeekdays,
  validateHabitDraft,
  weekdayNames,
  type HabitDraft,
  type HabitField,
} from '../domain/habit-rules';

import {
  habitIcons,
  type HabitIcon,
  parseHabitQuantity,
  type HabitConfiguration,
} from '../../../core/workspace-v6/habit-activity';
import { convertHabitQuantity } from '../../../core/workspace-v6/quantity';
import { IconComponent } from '../../../shared/ui/icon.component';
import { HabitIconPickerComponent } from './habit-icon-picker.component';

@Component({
  selector: 'app-habit-form',
  imports: [IconComponent, HabitIconPickerComponent, NgTemplateOutlet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './habit-form.component.html',
  styleUrls: [
    '../../../shared/ui/record-editor-sheet.css',
    './habit-form.component.css',
  ],
  host: { '[class.creating]': '!history()' },
})
export class HabitFormComponent implements OnInit {
  readonly history = input<HabitHistory | null>(null);
  readonly today = input.required<LocalDate>();
  readonly saving = input(false);
  readonly failed = input(false);
  readonly submitted = output<HabitDraft>();
  readonly cancelled = output<void>();

  protected readonly locale = inject(LocalizationService);
  protected readonly text = this.locale.habits;
  protected readonly habit = computed(() => this.history()?.habit);
  protected readonly initialStart = signal('');
  protected readonly locked = computed(() => {
    const original = this.history();
    const today = this.today();
    return (
      !!original &&
      (original.habit.startDate <= today ||
        original.schedules.some(({ effectiveFrom }) => effectiveFrom <= today))
    );
  });
  private readonly habits = inject(HabitsService);
  protected readonly ordered = computed(() => {
    if (this.history()) return orderedWeekdays(this.locale.language());
    const start = this.habits.weekStart();
    return [...weekdays.slice(start), ...weekdays.slice(0, start)];
  });
  protected readonly dayNames = computed(() =>
    weekdayNames(this.locale.language(), 'long'),
  );
  protected readonly dayLabels = computed(() =>
    weekdayNames(this.locale.language(), 'short'),
  );
  protected readonly selectedDays = signal<HabitSchedule['weekdays']>([]);
  protected readonly mode = signal<'daily' | 'weekdays' | 'flexible-weekly'>(
    'daily',
  );
  protected readonly kind = signal<'binary' | 'measurable'>('binary');
  protected readonly icons = computed(() => {
    const options: HabitIcon[] = ['circle', 'book', 'walk'];
    const current = this.history()?.icon;
    if (current && !options.includes(current)) options.push(current);
    return options;
  });
  protected readonly selectedIcon = signal<HabitIcon>('leaf');
  protected readonly custom = signal<'weekdays' | 'flexible-weekly'>(
    'weekdays',
  );
  protected readonly draftName = signal('');
  protected readonly targetInput = signal('');
  protected readonly unitInput = signal('');
  protected readonly weeklyInput = signal('3');
  protected readonly startDate = signal('');
  private readonly start =
    viewChild.required<ElementRef<HTMLInputElement>>('start');
  protected readonly goal = computed(() => {
    const language = this.locale.language();
    const t = this.text();
    const name = this.draftName().trim();
    if (!name) return t.previewName;
    if (!isLocalDate(this.startDate())) return t.previewStart;
    const rule = this.mode();
    const unit = this.unitInput().trim();
    const target = parseHabitQuantity(this.targetInput());
    const weekly = parseHabitQuantity(this.weeklyInput()) ?? 0;
    const issue = trackingError(rule, this.kind(), weekly, target, unit);
    if (issue === 'target') return t.previewTarget;
    if (issue === 'unit') return t.previewUnit;
    if (issue === 'weeklyDays') return t.previewWeekly;
    const number = new Intl.NumberFormat(language, {
      maximumFractionDigits: 3,
    });
    let schedule: string = t.dailyGoal;
    if (rule === 'weekdays') {
      const names = this.ordered()
        .filter((day) => this.selectedDays().includes(day))
        .map((day) => this.dayNames()[day]);
      if (!names.length) return t.daysError;
      schedule = t.selectedGoal.replace(
        '{days}',
        new Intl.ListFormat(language).format(names),
      );
    } else if (rule === 'flexible-weekly') {
      const days = weekly / 1000;
      schedule =
        days === 1
          ? t.singleWeeklyGoal
          : days === 2
            ? t.twoDayGoal
            : t.weeklyGoal.replace('{count}', number.format(days));
    }
    const isolate = (value: string) => '\u2068' + value + '\u2069';
    const values: Record<string, string> = {
      name: isolate(name),
      amount: number.format((target ?? 0) / 1000),
      unit: isolate(unit),
      schedule,
    };
    return (
      this.kind() === 'measurable' ? t.measuredGoal : t.binaryGoal
    ).replace(/\{(\w+)\}/g, (_, field: string) => values[field]);
  });
  protected readonly rule = computed(() =>
    this.history()?.rules?.find(({ until }) => until === null),
  );
  protected readonly invalid = signal<HabitField | null>(null);
  protected readonly unitConfirmation = signal<string | null>(null);
  private readonly injector = inject(Injector);
  private readonly confirmUnit =
    viewChild<ElementRef<HTMLButtonElement>>('confirmUnit');
  private readonly nameInput =
    viewChild.required<ElementRef<HTMLInputElement>>('nameInput');

  ngOnInit(): void {
    const schedules = this.history()?.schedules;
    const open = schedules?.find(({ effectiveTo }) => effectiveTo === null);
    this.initialStart.set(this.habit()?.startDate ?? this.today());
    this.startDate.set(this.initialStart());
    const days = open?.weekdays ?? [];
    const rule = this.rule();
    this.kind.set(rule?.kind === 'measurable' ? 'measurable' : 'binary');
    this.mode.set(
      rule?.schedule.kind ??
        (!schedules || days.length === weekdays.length ? 'daily' : 'weekdays'),
    );
    this.selectedDays.set(days.length === weekdays.length ? [] : days);
  }

  constructor() {
    afterNextRender(() => this.nameInput().nativeElement.focus());
  }

  protected toggleDay(
    day: HabitSchedule['weekdays'][number],
    checked: boolean,
  ): void {
    this.selectedDays.update((days) =>
      checked ? [...days, day] : days.filter((value) => value !== day),
    );
  }

  protected setCustom(value: 'weekdays' | 'flexible-weekly'): void {
    this.custom.set(value);
    this.mode.set(value);
    this.invalid.set(null);
  }

  protected submit(event: SubmitEvent, form: HTMLFormElement): void {
    event.preventDefault();
    if (this.saving()) return;
    const start = this.start().nativeElement;
    const values = new FormData(form);
    const result = validateHabitDraft(
      String(values.get('name') ?? ''),
      String(values.get('description') ?? ''),
      start.validity.badInput ? '' : start.value,
      this.mode() === 'weekdays' ? this.selectedDays() : [...weekdays],
    );
    if (typeof result === 'string') {
      this.invalid.set(result);
      const control = form.querySelector<HTMLElement>(
        '[name="' + result + '"]',
      );
      const details = control?.closest('details');
      if (details) details.open = true;
      control?.focus();
    } else {
      const weekly =
        parseHabitQuantity(String(values.get('weeklyDays') ?? '')) ?? 0;
      const target = parseHabitQuantity(String(values.get('target') ?? ''));
      const unit = String(values.get('unit') ?? '').trim();
      const invalid = trackingError(
        this.mode(),
        this.kind(),
        weekly,
        target,
        unit,
      );
      if (invalid) {
        this.invalid.set(invalid);
        form.querySelector<HTMLElement>('[name="' + invalid + '"]')?.focus();
        return;
      }
      const oldUnit = this.rule()?.target?.unit;
      const icon = this.history()
        ? (habitIcons.find((item) => item === values.get('icon')) ?? 'circle')
        : this.selectedIcon();
      const configuration: HabitConfiguration = {
        kind: this.kind(),
        icon:
          icon === 'circle'
            ? (this.history()?.unavailableIconKey ?? icon)
            : icon,
        schedule:
          this.mode() === 'flexible-weekly'
            ? { kind: 'flexible-weekly', days: weekly / 1000 }
            : this.mode() === 'weekdays'
              ? { kind: 'weekdays', days: result.weekdays }
              : { kind: 'daily' },
        target:
          this.kind() === 'measurable' && target
            ? {
                value: target,
                unit: {
                  id: oldUnit?.label === unit ? oldUnit.id : unit,
                  label: unit,
                },
              }
            : null,
      };
      const todayTotal = this.history()?.totals?.find(
        (row) => row.date === this.today(),
      );
      if (
        oldUnit &&
        configuration.target &&
        oldUnit.id !== configuration.target.unit.id &&
        convertHabitQuantity(todayTotal?.total ?? 0, oldUnit.label, unit) ===
          undefined
      ) {
        const confirmation = JSON.stringify([
          this.today(),
          todayTotal?.revision,
          result,
          configuration,
        ]);
        if (this.unitConfirmation() !== confirmation) {
          this.invalid.set(null);
          this.unitConfirmation.set(confirmation);
          afterNextRender(() => this.confirmUnit()?.nativeElement.focus(), {
            injector: this.injector,
          });
          return;
        }
        configuration.unitReset = { totalRevision: todayTotal?.revision };
      }
      this.invalid.set(null);
      this.submitted.emit({ ...result, configuration });
    }
  }
}
function trackingError(
  mode: HabitConfiguration['schedule']['kind'],
  kind: HabitConfiguration['kind'],
  weekly: number,
  target: number | undefined,
  unit: string,
): HabitField | null {
  if (
    mode === 'flexible-weekly' &&
    (weekly % 1000 !== 0 || weekly < 1000 || weekly > 7000)
  )
    return 'weeklyDays';
  if (kind === 'measurable') {
    if (!target) return 'target';
    if (!unit || unit.length > 48 || /[\p{Cc}\p{Cf}]/u.test(unit))
      return 'unit';
  }
  return null;
}
