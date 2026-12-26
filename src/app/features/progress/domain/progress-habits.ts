import {
  addCalendarDays,
  type LocalDate,
} from '../../../core/clock/local-date';
import {
  habitActivityOn,
  scheduleOn,
  weekdayOf,
} from '../../../core/domain/habit-history';
import {
  habitDayCredit,
  habitRuleEligible,
  habitRuleOn,
  habitWeek,
  habitWeeklyTarget,
} from '../../../core/workspace-v6/habit-activity';
import type { DateRange, ReportRecords } from './progress-report';

export interface HabitSample {
  credit: number;
  eligible: number;
}

function mean(samples: HabitSample | undefined) {
  return samples?.eligible ? samples.credit / samples.eligible : null;
}

function byHabit<T extends { habitId: string }>(records: readonly T[]) {
  const groups = new Map<string, T[]>();
  for (const row of records) {
    const group = groups.get(row.habitId);
    if (group) group.push(row);
    else groups.set(row.habitId, [row]);
  }
  return groups;
}

export function reportHabits(
  records: ReportRecords,
  range: DateRange,
  today: LocalDate,
  weekStart: number,
) {
  const { portableHabits } = records;
  const ruleGroups = byHabit(
    portableHabits?.habitRules ?? records.habitRules ?? [],
  );
  const scheduleGroups = byHabit(records.schedules);
  const completionGroups = byHabit(records.completions);
  const totalGroups = byHabit(portableHabits?.habitDayTotals ?? []);
  const epochs = new Map(
    portableHabits?.habitHistoryEpochs.map((row) => [row.habitId, row]),
  );
  const byDay = new Map<LocalDate, HabitSample>();
  const add = (
    map: Map<LocalDate, HabitSample>,
    date: LocalDate,
    credit: number,
  ) => {
    const sample = map.get(date) ?? { credit: 0, eligible: 0 };
    sample.credit += credit;
    sample.eligible++;
    map.set(date, sample);
  };
  let uncertainHabits = 0;
  let habitScheduled = 0;
  let habitCompleted = 0;
  const habits = records.habits.flatMap((habit) => {
    const id = habit.id;
    const epoch = epochs.get(id);
    const start =
      [range.from, habit.startDate, epoch?.trackingFrom ?? habit.startDate]
        .sort()
        .at(-1) ?? range.from;
    const end = range.through;
    if (start > end) return [];
    const schedules = scheduleGroups.get(id) ?? [];
    const rules = ruleGroups.get(id) ?? [];
    const completions = (completionGroups.get(id) ?? []).filter(
      (row) => !epoch || row.scheduledDate >= epoch.trackingFrom,
    );
    const completed = new Map(
      completions.map((row) => [row.scheduledDate, row]),
    );
    const amounts = new Map(
      (totalGroups.get(id) ?? [])
        .filter((row) => row.epoch === (epoch?.epoch ?? 0))
        .map((row) => [row.date, row.total]),
    );
    const status = (date: LocalDate) => {
      if (epoch && date < epoch.trackingFrom)
        return { type: 'inactive' } as const;
      const activity = habitActivityOn(habit, date);
      if (activity !== 'active') return { type: activity } as const;
      const rule = habitRuleOn(rules, date);
      const schedule = scheduleOn(schedules, date);
      if (!schedule) return { type: 'unknown' } as const;
      if (
        rule
          ? !habitRuleEligible(habit, rule, date, epoch)
          : !schedule.weekdays.includes(weekdayOf(date))
      )
        return { type: 'inactive' } as const;
      return {
        type: 'eligible',
        rule,
        credit: habitDayCredit(
          rule,
          amounts.get(date) ?? 0,
          completed.has(date),
        ),
      } as const;
    };
    let missingDays = false;
    let uncertain = false;
    let eligible = 0;
    let credit = 0;
    let dailyDays = 0;
    let dailyDone = 0;
    const points = new Map<LocalDate, HabitSample>();
    const weeks = new Set<LocalDate>();
    const partialWeeks: {
      from: LocalDate;
      through: LocalDate;
      count: number;
      target: number | null;
    }[] = [];
    const recentScheduled = completions
      .filter(
        ({ scheduledDate }) =>
          scheduledDate >= start &&
          scheduledDate <= end &&
          status(scheduledDate).type === 'eligible',
      )
      .sort((a, b) => b.scheduledDate.localeCompare(a.scheduledDate))
      .slice(0, 5);
    let date = start;
    while (date <= end) {
      const day = status(date);
      if (day.type === 'unknown') missingDays = true;
      if (day.type === 'eligible') {
        if (day.rule?.schedule.kind === 'flexible-weekly') {
          const dates = habitWeek(date, weekStart);
          const from = dates[0];
          const through = dates[6];
          if (!weeks.has(from)) {
            weeks.add(from);
            const days = dates.map((date) => ({ date, state: status(date) }));
            const weekly = days.filter(
              ({ state }) =>
                state.type === 'eligible' &&
                state.rule?.schedule.kind === 'flexible-weekly',
            );
            const window = weekly.filter(
              ({ date }) => date >= range.from && date <= end,
            );
            const target = habitWeeklyTarget(rules, dates, today);
            const count = window.filter(
              ({ state }) => state.type === 'eligible' && state.credit === 1,
            ).length;
            if (
              from >= range.from &&
              through <= end &&
              through < today &&
              weekly.length === 7 &&
              target !== null
            ) {
              const value = Math.min(1, count / target);
              credit += value;
              eligible++;
              for (const { date } of weekly) add(points, date, value);
            } else {
              partialWeeks.push({ from, through, count, target });
              if (
                target === null ||
                days.some(({ state }) => state.type === 'unknown')
              )
                uncertain = true;
            }
          }
        } else if (date < today || day.credit === 1) {
          credit += day.credit;
          eligible++;
          dailyDays++;
          dailyDone += Number(day.credit === 1);
          add(points, date, day.credit);
        }
      }
      if (date === end) break;
      date = addCalendarDays(date, 1);
    }
    if (uncertain || missingDays) uncertainHabits++;
    if (!missingDays) {
      habitScheduled += dailyDays;
      habitCompleted += dailyDone;
      for (const [date, value] of points)
        add(byDay, date, value.credit / value.eligible);
    }
    return eligible || partialWeeks.length || uncertain || missingDays
      ? [
          {
            habit,
            rate: missingDays ? null : mean({ credit, eligible }),
            recentScheduled,
            partialWeeks,
          },
        ]
      : [];
  });
  const rates = habits.flatMap(({ rate }) => (rate === null ? [] : [rate]));
  return {
    habits,
    habitScheduled,
    habitCompleted,
    uncertainHabits,
    habitRate: rates.length
      ? rates.reduce((sum, rate) => sum + rate, 0) / rates.length
      : null,
    habitByDay: byDay,
    habitActivity:
      [...byDay.values()].some(({ credit }) => credit > 0) ||
      habits.some(({ partialWeeks }) =>
        partialWeeks.some(({ count }) => count > 0),
      ),
  };
}
