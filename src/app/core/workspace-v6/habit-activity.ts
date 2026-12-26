import {
  addCalendarDays,
  type IsoInstant,
  type LocalDate,
} from '../clock/local-date';
import { habitActivityOn, weekdayOf } from '../domain/habit-history';
import { quantity } from './quantity';
import type { Habit } from '../domain/workspace-records';
import type { Mixed } from './mixed-contract';

type Extensions = Mixed['extensions'];
export type HabitRule = Extensions['habitRules'][number];
export type HabitTotal = Extensions['habitDayTotals'][number];
export type HabitEpoch = Extensions['habitHistoryEpochs'][number];
export { habitIcons, type HabitIcon } from '../domain/habit-icons';
export type HabitConfiguration = Pick<
  HabitRule,
  'kind' | 'schedule' | 'target'
> & { icon: string; unitReset?: { totalRevision: number | undefined } };
export type HabitPortable = Pick<
  Extensions,
  | 'habitRules'
  | 'habitDayTotals'
  | 'habitHistoryEpochs'
  | 'habitIcons'
  | 'habitOrder'
>;

export function habitRuleOn(rules: readonly HabitRule[], date: LocalDate) {
  return rules.find(
    (rule) => rule.from <= date && (!rule.until || date < rule.until),
  );
}

export function habitRuleEligible(
  habit: Habit,
  rule: HabitRule,
  date: LocalDate,
  epoch?: HabitEpoch,
) {
  return (
    habitActivityOn(habit, date) === 'active' &&
    (!epoch || date >= epoch.trackingFrom) &&
    (rule.schedule.kind !== 'weekdays' ||
      rule.schedule.days.includes(weekdayOf(date)))
  );
}

export function habitDayCredit(
  rule: HabitRule | undefined,
  quantity: number,
  completed: boolean,
): number {
  return rule?.target
    ? Math.min(1, quantity / rule.target.value)
    : Number(completed);
}

export function parseHabitQuantity(input: string): number | undefined {
  const raw = input
    .trim()
    .replace(/[٠-٩۰-۹]/g, (digit) => String(digit.charCodeAt(0) & 15))
    .replace('٫', '.');
  if (!/^\d+(?:\.\d{1,3})?$/.test(raw)) return;
  const [whole, fraction = ''] = raw.split('.');
  const value = Number(whole) * 1000 + Number(fraction.padEnd(3, '0'));
  return quantity(value) ? value : undefined;
}

export function habitWeek(date: LocalDate, start: number): LocalDate[] {
  const offset = (weekdayOf(date) + 7 - start) % 7;
  return Array.from({ length: 7 }, (_, index) =>
    addCalendarDays(date, index - offset),
  );
}

export function habitWeeklyTarget(
  rules: readonly HabitRule[],
  dates: readonly LocalDate[],
  today: LocalDate,
): number | null {
  for (let index = dates.length - 1; index >= 0; index--) {
    const date = dates[index];
    if (date > today) continue;
    const schedule = habitRuleOn(rules, date)?.schedule;
    if (schedule?.kind === 'flexible-weekly') return schedule.days;
  }
  return null;
}

export interface HabitPortableAccess {
  rules(): Promise<HabitRule[]>;
  history(): Promise<HabitPortable>;
  configure(
    id: string,
    config: HabitConfiguration,
    date: LocalDate,
  ): Promise<void>;
  log(
    observed: HabitTotal | undefined,
    rule: HabitRule,
    date: LocalDate,
    today: LocalDate,
    value: number,
    add: boolean,
    expectedEpoch: number,
    expectedHabit: IsoInstant,
    operationId: string,
  ): Promise<void>;
  clearHistory(habit: Habit, date: LocalDate, now: IsoInstant): Promise<void>;
  reorder(
    baseline: HabitPortable['habitOrder'],
    ids: string[],
    id: string,
    neighbor: string,
  ): Promise<void>;
}
