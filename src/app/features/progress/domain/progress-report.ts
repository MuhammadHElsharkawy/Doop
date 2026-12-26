import {
  addCalendarDays,
  isLocalDate,
  projectLocalDate,
  type LocalDate,
} from '../../../core/clock/local-date';
import {
  countsTowardFocusedTime,
  focusTimeOnDates,
} from '../../../core/domain/focus-metrics';
import type { DurationGoal } from '../../../core/domain/duration-goals';
import { reportHabits } from './progress-habits';
import { weekdayOf } from '../../../core/domain/habit-history';
import type {
  FocusSession,
  Habit,
  HabitCompletion,
  HabitSchedule,
  Task,
} from '../../../core/domain/workspace-records';
import { periodStart } from '../../habits/domain/habit-rules';
import { isOverdue } from '../../tasks/domain/task-rules';

export const periods = ['today', 'week', 'month', 'custom'] as const;
export type Period = (typeof periods)[number];
export interface DateRange {
  from: LocalDate;
  through: LocalDate;
}
import type {
  HabitPortable,
  HabitRule,
} from '../../../core/workspace-v6/habit-activity';
import type { TaskEvent } from '../../../core/workspace-v6/task-activity';
import type { Mixed } from '../../../core/workspace-v6/mixed-contract';

export interface ReportRecords {
  habitRules?: readonly HabitRule[];
  portableHabits?: HabitPortable;
  taskEvents?: readonly TaskEvent[];
  focusEvidence?: Mixed['extensions']['focusEvidence'];
  tasks: readonly Task[];
  habits: readonly Habit[];
  schedules: readonly HabitSchedule[];
  completions: readonly HabitCompletion[];
  sessions: readonly FocusSession[];
}

export const trendPageSize = 30;
const dayMs = 86_400_000;
const daysBetween = (from: LocalDate, through: LocalDate) =>
  (Date.parse(through) - Date.parse(from)) / dayMs;
const inRange = (date: LocalDate, range: DateRange) =>
  date >= range.from && date <= range.through;

export function reportPeriod(
  period: Period,
  today: LocalDate,
  from: string,
  through: string,
  weekStart = 6,
  anchor = today,
): DateRange | null {
  if (period === 'custom') {
    return isLocalDate(from) &&
      isLocalDate(through) &&
      from <= through &&
      through <= today
      ? { from, through }
      : null;
  }
  const natural = naturalPeriod(period, anchor, weekStart);
  return natural.from > today
    ? null
    : {
        from: natural.from,
        through: natural.through < today ? natural.through : today,
      };
}

function naturalPeriod(
  period: Exclude<Period, 'custom'>,
  anchor: LocalDate,
  weekStart: number,
): DateRange {
  if (period === 'today') return { from: anchor, through: anchor };
  if (period === 'week') {
    const offset = (weekdayOf(anchor) + 7 - weekStart) % 7;
    return {
      from: periodStart(anchor, offset + 1),
      through: boundedDays(anchor, 6 - offset),
    };
  }
  const date = new Date(anchor + 'T00:00:00Z');
  date.setUTCDate(1);
  const from = date.toISOString().slice(0, 10) as LocalDate;
  date.setUTCMonth(date.getUTCMonth() + 1, 0);
  return { from, through: date.toISOString().slice(0, 10) as LocalDate };
}

function boundedDays(date: LocalDate, days: number): LocalDate {
  const first = '0000-01-01' as LocalDate;
  const last = '9999-12-31' as LocalDate;
  return addCalendarDays(
    date,
    Math.max(
      -daysBetween(first, date),
      Math.min(days, daysBetween(date, last)),
    ),
  );
}

export function adjacentPeriod(
  period: Exclude<Period, 'custom'>,
  anchor: LocalDate,
  weekStart: number,
  direction: -1 | 1,
): LocalDate {
  const range = naturalPeriod(period, anchor, weekStart);
  return boundedDays(direction < 0 ? range.from : range.through, direction);
}

export function comparisonRange(
  period: Period,
  range: DateRange,
  today: LocalDate,
  weekStart: number,
) {
  const through =
    range.through === today ? boundedDays(today, -1) : range.through;
  if (through < range.from || through === today) return null;
  const duration = daysBetween(range.from, through);
  const previousEnd = boundedDays(range.from, -1);
  if (previousEnd === range.from) return null;
  const previous =
    period === 'custom'
      ? { from: boundedDays(previousEnd, -duration), through: previousEnd }
      : naturalPeriod(period, previousEnd, weekStart);
  if (
    period !== 'custom' &&
    through === naturalPeriod(period, range.from, weekStart).through
  )
    return { current: { from: range.from, through }, previous };
  if (daysBetween(previous.from, previous.through) < duration) return null;
  return {
    current: { from: range.from, through },
    previous: {
      from: previous.from,
      through: boundedDays(previous.from, duration),
    },
  };
}

export function trendPage(range: DateRange, page: number): DateRange {
  const span = daysBetween(range.from, range.through);
  const offset = Math.min(span, page * trendPageSize);
  return {
    from: addCalendarDays(
      range.through,
      -Math.min(span, offset + trendPageSize - 1),
    ),
    through: addCalendarDays(range.through, -offset),
  };
}

export function buildProgress(
  records: ReportRecords,
  range: DateRange,
  today: LocalDate,
  weekStart = 6,
) {
  range = { ...range, through: range.through < today ? range.through : today };
  const focusMsByDay = new Map<LocalDate, number>();
  const verifiedMsByDay = new Map<LocalDate, number>();
  const timersByDay = new Map<LocalDate, number>();
  let focusMilliseconds = 0;
  let legacyFocusSeconds = 0;
  let timers = 0;
  let stopwatches = 0;
  const evidence = new Map(
    records.focusEvidence?.map(({ sessionId, segments }) => [
      sessionId,
      segments,
    ]),
  );
  focusTimeOnDates(
    records.sessions,
    evidence,
    (date, milliseconds, verified) => {
      if (!inRange(date, range)) return;
      focusMilliseconds += milliseconds;
      focusMsByDay.set(date, (focusMsByDay.get(date) ?? 0) + milliseconds);
      if (verified)
        verifiedMsByDay.set(
          date,
          (verifiedMsByDay.get(date) ?? 0) + milliseconds,
        );
      else legacyFocusSeconds += milliseconds / 1000;
    },
  );
  for (const session of records.sessions) {
    const date = session.completionLocalDate;
    if (!inRange(date, range) || !countsTowardFocusedTime(session)) continue;
    if (session.type === 'timer') {
      timers++;
      timersByDay.set(date, (timersByDay.get(date) ?? 0) + 1);
    } else stopwatches++;
  }

  const tasks = new Map(records.tasks.map((task) => [task.id, task]));
  const latest = new Map<string, { task: Task; date: LocalDate; at: string }>();
  const tasksByDay = new Map<LocalDate, Set<string>>();
  const knownCompletions = new Set<string>();
  for (const event of records.taskEvents ?? []) {
    if (event.transition !== 'completed') continue;
    knownCompletions.add(event.taskId + ':' + event.at);
    const task = tasks.get(event.taskId);
    if (!task || !inRange(event.date, range)) continue;
    const daily = tasksByDay.get(event.date) ?? new Set<string>();
    daily.add(task.id);
    tasksByDay.set(event.date, daily);
    if ((latest.get(task.id)?.at ?? '') < event.at)
      latest.set(task.id, { task, date: event.date, at: event.at });
  }
  let currentCompleted = 0;
  let pending = 0;
  let overdue = 0;
  let missingTasks = false;
  const unknownTaskDays = new Set<LocalDate>();
  for (const task of records.tasks) {
    if (!task.deletedAt) {
      if (task.status === 'completed') currentCompleted++;
      else pending++;
      if (isOverdue(task, today)) overdue++;
    }
    if (
      task.completedAt &&
      !knownCompletions.has(task.id + ':' + task.completedAt)
    ) {
      const date = projectLocalDate(new Date(task.completedAt));
      if (date && inRange(date, range)) {
        missingTasks = true;
        unknownTaskDays.add(date);
      }
    }
  }
  const habitReport = reportHabits(records, range, today, weekStart);
  return {
    ...habitReport,
    today,
    focusSeconds: focusMilliseconds / 1000,
    legacyFocusSeconds,
    verifiedMsByDay,
    timers,
    stopwatches,
    tasksCompleted: latest.size,
    missingTasks,
    unknownTaskDays,
    currentCompleted,
    completedTaskHistory: [...latest.values()].sort((a, b) =>
      b.at.localeCompare(a.at),
    ),
    pending,
    overdue,
    recent: habitReport.habits
      .flatMap((row) => row.recentScheduled)
      .sort(
        (a, b) =>
          b.scheduledDate.localeCompare(a.scheduledDate) ||
          b.completedAt.localeCompare(a.completedAt),
      ),
    focusMsByDay,
    tasksByDay,
    timersByDay,
  };
}

export function durationGoalMetrics(
  goals: readonly DurationGoal[],
  verifiedMsByDay: ReadonlyMap<LocalDate, number>,
  range: DateRange,
  today: LocalDate,
) {
  let eligible = 0;
  let achieved = 0;
  let milliseconds = 0;
  for (const goal of goals) {
    if (!goal.enabled) continue;
    const from = goal.from > range.from ? goal.from : range.from;
    let through =
      range.through < today ? range.through : boundedDays(today, -1);
    if (goal.until !== null && goal.until <= through)
      through = boundedDays(goal.until, -1);
    if (through >= today || through < from) continue;
    eligible += daysBetween(from, through) + 1;
    for (const [date, value] of verifiedMsByDay) {
      if (date < from || date > through) continue;
      milliseconds += value;
      if (value >= goal.targetMinutes * 60_000) achieved++;
    }
  }
  return {
    eligible,
    achievement: eligible ? achieved / eligible : null,
    averageSeconds: eligible ? milliseconds / (eligible * 1000) : null,
  };
}

export function trendRows(
  report: ReturnType<typeof buildProgress>,
  range: DateRange,
) {
  return Array.from(
    { length: daysBetween(range.from, range.through) + 1 },
    (_, index) => {
      const date = addCalendarDays(range.from, index);
      const habits = report.habitByDay.get(date);
      const tasks = report.tasksByDay.get(date)?.size ?? 0;
      return {
        date,
        focusSeconds: (report.focusMsByDay.get(date) ?? 0) / 1000,
        tasksCompleted:
          tasks || !report.unknownTaskDays.has(date) ? tasks : null,
        timers: report.timersByDay.get(date) ?? 0,
        habitRate: habits ? habits.credit / habits.eligible : null,
        scheduled: habits?.eligible ?? 0,
        completed: habits?.credit ?? 0,
      };
    },
  );
}
