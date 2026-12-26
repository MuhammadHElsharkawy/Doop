import {
  addCalendarDays,
  isLocalDate,
  type LocalDate,
} from '../../../core/clock/local-date';
import {
  habitActivityOn,
  scheduleOn,
  weekdayOf,
} from '../../../core/domain/habit-history';
import type {
  Habit,
  HabitCompletion,
  HabitSchedule,
} from '../../../core/domain/workspace-records';

type History = {
  habit: Habit;
  schedules: readonly HabitSchedule[];
  completions: readonly HabitCompletion[];
};

export function historyDay(
  history: History,
  date: LocalDate,
  today: LocalDate,
  completed: boolean,
):
  | 'futureDate'
  | 'beforeTracking'
  | 'inactiveDate'
  | 'unknownDate'
  | 'retainedDate'
  | 'rest'
  | 'done'
  | 'incompleteDate' {
  if (date > today) return 'futureDate';
  if (date < history.habit.startDate) return 'beforeTracking';
  const activity = habitActivityOn(history.habit, date);
  if (activity === 'inactive') return 'inactiveDate';
  const schedule = scheduleOn(history.schedules, date);
  if (activity === 'unknown' || !schedule) return 'unknownDate';
  if (!schedule.weekdays.includes(weekdayOf(date)))
    return completed ? 'retainedDate' : 'rest';
  return completed ? 'done' : 'incompleteDate';
}

const ordinal = (date: LocalDate) => Date.parse(date) / 86_400_000;
const weekday = (day: number) => (((day + 4) % 7) + 7) % 7;

function countOccurrences(
  start: number,
  end: number,
  weekdays: readonly number[],
): number {
  const length = Math.max(0, end - start);
  const first = weekday(start);
  return (
    Math.floor(length / 7) * weekdays.length +
    weekdays.filter((day) => (day - first + 7) % 7 < length % 7).length
  );
}

/** Walk effective intervals and stored completions without enumerating historical dates. */
export function binaryHistory(
  { habit, schedules, completions }: History,
  today: LocalDate,
) {
  const through = ordinal(today);
  const start = ordinal(habit.startDate);
  const end =
    habit.deletedLocalDate && habit.deletedLocalDate !== 'unknown'
      ? Math.min(through + 1, ordinal(habit.deletedLocalDate))
      : through + 1;
  const versions = schedules
    .map((schedule) => ({
      from: ordinal(schedule.effectiveFrom),
      until: schedule.effectiveTo ? ordinal(schedule.effectiveTo) : Infinity,
      weekdays: schedule.weekdays,
    }))
    .sort((a, b) => a.from - b.from);
  const archives = habit.archivePeriods
    .map((period) => ({
      from: ordinal(period.from),
      until: period.until ? ordinal(period.until) : Infinity,
    }))
    .sort((a, b) => a.from - b.from);
  const boundaries = [
    ...new Set([
      start,
      end,
      ...[...versions, ...archives].flatMap(({ from, until }) =>
        [from, until].filter((day) => day > start && day < end),
      ),
    ]),
  ].sort((a, b) => a - b);
  const dates = [
    ...new Set(completions.map(({ scheduledDate }) => ordinal(scheduledDate))),
  ]
    .filter((day) => day >= start && day < end)
    .sort((a, b) => a - b);

  let version = 0;
  let archive = 0;
  let completion = 0;
  let streak = 0;
  let longest = 0;
  let eligible = 0;
  let completed = 0;
  let partial = false;
  let currentKnown = true;

  if (start >= end)
    return { current: 0, longest, eligible, completed, partial };
  for (let index = 0; index < boundaries.length - 1; index++) {
    const from = boundaries[index];
    const until = boundaries[index + 1];
    while (versions[version]?.until <= from) version++;
    while (archives[archive]?.until <= from) archive++;
    while (dates[completion] < from) completion++;
    if (archives[archive]?.from <= from) {
      streak = 0;
      currentKnown = true;
      continue;
    }
    const schedule = versions[version];
    if (
      habit.deletedLocalDate === 'unknown' ||
      !schedule ||
      schedule.from > from
    ) {
      streak = 0;
      currentKnown = false;
      partial = true;
      continue;
    }
    let cursor = from;
    while (dates[completion] < until) {
      const day = dates[completion++];
      if (!schedule.weekdays.some((scheduled) => scheduled === weekday(day)))
        continue;
      if (countOccurrences(cursor, day, schedule.weekdays)) {
        streak = 0;
        currentKnown = true;
      }
      completed++;
      longest = Math.max(longest, ++streak);
      cursor = day + 1;
    }

    // A scheduled today enters the denominator only after a verified completion.
    const countedThrough =
      until === through + 1 && cursor !== until ? through : until;
    eligible += countOccurrences(from, countedThrough, schedule.weekdays);
    if (countOccurrences(cursor, countedThrough, schedule.weekdays)) {
      streak = 0;
      currentKnown = true;
    }
  }
  return {
    current: currentKnown ? streak : null,
    longest,
    eligible,
    completed,
    partial,
  };
}

export function monthDate(date: LocalDate, offset: number): LocalDate | null {
  const yearMonth =
    Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7)) - 1 + offset;
  if (yearMonth < 0 || yearMonth >= 120_000) return null;
  const month =
    String(Math.floor(yearMonth / 12)).padStart(4, '0') +
    '-' +
    String((yearMonth % 12) + 1).padStart(2, '0');
  let day = Number(date.slice(8));
  while (day > 0) {
    const candidate = month + '-' + String(day--).padStart(2, '0');
    if (isLocalDate(candidate)) return candidate;
  }
  return null;
}

export function monthDays(date: LocalDate): LocalDate[] {
  const start = date.slice(0, 8) + '01';
  if (!isLocalDate(start)) return [];
  const dates: LocalDate[] = [];
  for (let index = 0; index < 31; index++) {
    const day = addCalendarDays(start, index);
    if (day.slice(0, 7) !== start.slice(0, 7)) break;
    dates.push(day);
  }
  return dates;
}
