import {
  addCalendarDays,
  type LocalDate,
} from '../../../core/clock/local-date';
import { habitActivityOn } from '../../../core/domain/habit-history';
import type {
  HabitHistory,
  ScheduledHabit,
} from '../application/habits.service';
import {
  habitRuleOn,
  habitWeek,
  habitWeeklyTarget,
} from '../../../core/workspace-v6/habit-activity';
import { binaryHistory } from './binary-habit-history';

export function habitStatistics(
  history: HabitHistory,
  today: LocalDate,
  weekStart: number,
  day: (date: LocalDate) => ScheduledHabit | undefined,
) {
  const active = habitRuleOn(history.rules ?? [], today);
  if (active?.schedule.kind !== 'flexible-weekly') {
    const measured = (history.totals ?? []).flatMap((total) =>
      day(total.date)?.done
        ? [
            {
              id: total.id,
              habitId: total.habitId,
              scheduledDate: total.date,
              habitNameSnapshot: history.habit.name,
              completedAt: history.habit.createdAt,
            },
          ]
        : [],
    );
    const weekly = (history.rules ?? []).filter(
      (rule) => rule.schedule.kind === 'flexible-weekly',
    );
    const schedules = weekly.reduce(
      (versions, rule) =>
        versions.flatMap((schedule) => {
          if (
            (schedule.effectiveTo && schedule.effectiveTo <= rule.from) ||
            (rule.until && rule.until <= schedule.effectiveFrom)
          )
            return [schedule];
          return [
            ...(schedule.effectiveFrom < rule.from
              ? [{ ...schedule, effectiveTo: rule.from }]
              : []),
            ...(rule.until &&
            (!schedule.effectiveTo || rule.until < schedule.effectiveTo)
              ? [{ ...schedule, effectiveFrom: rule.until }]
              : []),
          ];
        }),
      history.schedules,
    );
    return {
      ...binaryHistory(
        {
          ...history,
          schedules,
          completions: [...history.completions, ...measured],
        },
        today,
      ),
      weekly: false,
      attainment: null,
    };
  }

  const first =
    (history.rules ?? [])
      .filter((row) => row.schedule.kind === 'flexible-weekly')
      .map(({ from }) => from)
      .sort()[0] ?? today;
  const start =
    first < history.habit.startDate ? history.habit.startDate : first;
  const until = habitWeek(today, weekStart)[0];
  let cursor = habitWeek(start, weekStart)[0];
  let current = 0;
  let longest = 0;
  let completed = 0;
  let eligible = 0;
  let sum = 0;
  let partial = false;
  for (let index = 0; index < 5200 && cursor <= until; index++) {
    const dates = habitWeek(cursor, weekStart);
    const covered = dates.every((date) => {
      const rule = habitRuleOn(history.rules ?? [], date);
      if (
        rule?.schedule.kind !== 'flexible-weekly' ||
        habitActivityOn(history.habit, date) !== 'active'
      )
        return false;
      return true;
    });
    const open = cursor === until;
    const target = habitWeeklyTarget(history.rules ?? [], dates, today);
    const count = dates.filter(
      (date) =>
        date <= today &&
        habitRuleOn(history.rules ?? [], date)?.schedule.kind ===
          'flexible-weekly' &&
        day(date)?.done,
    ).length;
    if (!covered || target === null) {
      partial = true;
      if (!open) current = 0;
    } else if (count >= target) {
      current++;
      longest = Math.max(longest, current);
      if (!open) completed++;
    } else if (!open) current = 0;
    if (!open && covered && target !== null) {
      eligible++;
      sum += Math.min(1, count / target);
    }
    cursor = addCalendarDays(cursor, 7);
  }
  if (cursor <= until)
    return {
      current: null,
      longest: 0,
      completed,
      eligible: 0,
      partial: true,
      weekly: true,
      attainment: null,
    };
  return {
    current,
    longest,
    completed,
    eligible,
    partial,
    weekly: true,
    attainment: eligible ? sum / eligible : null,
  };
}
