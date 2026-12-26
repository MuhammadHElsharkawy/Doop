import {
  toIsoInstant,
  addCalendarDays,
  type LocalDate,
} from '../../src/app/core/clock/local-date';
import {
  habitActivityOn,
  weekdayOf,
} from '../../src/app/core/domain/habit-history';
import { countsTowardFocusedTime } from '../../src/app/core/domain/focus-metrics';
import { day, fixture } from '../measurable-backup/fixtures';
import type { Mixed } from './mixed-contract';

const id = (n: number) =>
  '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const at = (time: string) => toIsoInstant(new Date(time));
const civil = (number: number) =>
  day('2026-03-' + String(number).padStart(2, '0'));
const midnight = at('2026-03-09T00:00:00Z');
const focusStart = at('2026-03-08T23:55:00Z');
const focusEnd = at('2026-03-09T00:20:00Z');
const started = at('2026-03-09T10:00:00Z');
const stopped = at('2026-03-09T10:01:00Z');
const base = fixture.base;
const saved = base.sessions[0];

export const mixedFixture: Mixed = {
  format: 'doop-backup',
  version: 3,
  workspace: { lineageId: id(1), snapshotId: id(2), sourceRevision: 23 },
  base: {
    ...base,
    exportedAt: at('2026-03-16T12:00:00Z'),
    tasks: [
      ...base.tasks,
      {
        ...base.tasks[0],
        id: 'pending',
        title: 'Pending proposal',
        status: 'pending',
        completedAt: null,
        deletedAt: null,
      },
    ],
    habits: [
      base.habits[0],
      {
        ...base.habits[1],
        archivePeriods: [{ from: civil(8), until: civil(9) }],
      },
    ],
    completions: [
      ...base.completions,
      ...[9, 11].map((number) => ({
        id: 'walk-fixture-' + number,
        habitId: 'walk',
        habitNameSnapshot: 'Walk',
        scheduledDate: civil(number),
        completedAt: at(civil(number) + 'T12:00:00Z'),
      })),
    ],
    sessions: [
      saved,
      {
        ...saved,
        id: 'pomodoro',
        type: 'timer',
        startedAt: focusStart,
        endedAt: focusEnd,
        plannedDurationSeconds: 1500,
        actualDurationSeconds: 1500,
      },
      {
        ...saved,
        id: 'interrupted',
        type: 'timer',
        startedAt: started,
        endedAt: stopped,
        plannedDurationSeconds: 300,
        status: 'partial',
      },
      {
        ...saved,
        id: 'unverified',
        type: 'timer',
        plannedDurationSeconds: 300,
        status: 'partial',
        actualDurationSeconds: 30,
      },
      { ...saved, id: 'removed' },
    ],
  },
  extensions: {
    taskDetails: [
      {
        taskId: 'pending',
        revision: 1,
        description: 'Portable test description',
        tags: ['design', 'مراجعة'],
      },
    ],
    taskOrders: [
      { group: 'pending', revision: 1, ids: ['pending'] },
      { group: 'completed', revision: 1, ids: [] },
    ],
    taskCompletionEvents: [
      {
        id: id(3),
        taskId: 'task',
        sequence: 1,
        transition: 'completed',
        at: base.exportedAt,
        date: civil(9),
        offsetMinutes: 0,
      },
    ],
    habitIcons: [{ habitId: 'reading', revision: 1, iconKey: 'book' }],
    habitOrder: { revision: 1, ids: ['walk', 'reading'] },
    habitRules: [
      {
        id: id(4),
        habitId: 'reading',
        revision: 1,
        from: civil(6),
        until: civil(8),
        kind: 'measurable',
        schedule: { kind: 'weekdays', days: [5, 6] },
        target: { value: 20_125, unit: { id: 'pages', label: 'صفحات' } },
      },
      {
        id: id(5),
        habitId: 'reading',
        revision: 2,
        from: civil(8),
        until: null,
        kind: 'measurable',
        schedule: { kind: 'weekdays', days: [0, 1] },
        target: { value: 25_375, unit: { id: 'pages', label: 'صفحات' } },
      },
      {
        id: id(6),
        habitId: 'walk',
        revision: 1,
        from: civil(6),
        until: null,
        kind: 'binary',
        schedule: { kind: 'flexible-weekly', days: 2 },
        target: null,
      },
    ],
    habitDayTotals: [
      {
        id: id(7),
        habitId: 'reading',
        date: civil(7),
        ruleId: id(4),
        epoch: 1,
        revision: 2,
        total: 20_500,
      },
      {
        id: id(8),
        habitId: 'reading',
        date: civil(9),
        ruleId: id(5),
        epoch: 1,
        revision: 1,
        total: 12_250,
      },
    ],
    habitHistoryEpochs: [
      {
        habitId: 'reading',
        epoch: 1,
        trackingFrom: civil(6),
        clearedAt: at('2026-03-06T00:00:00Z'),
      },
    ],
    focusEvidence: [
      {
        sessionId: 'pomodoro',
        revision: 1,
        kind: 'verified/live',
        segments: [
          {
            from: focusStart,
            until: midnight,
            focusedMs: 300_000,
            date: civil(8),
            offsetMinutes: 0,
          },
          {
            from: midnight,
            until: focusEnd,
            focusedMs: 1_200_000,
            date: civil(9),
            offsetMinutes: 0,
          },
        ],
      },
      {
        sessionId: 'interrupted',
        revision: 1,
        kind: 'verified/checkpoint',
        segments: [
          {
            from: started,
            until: stopped,
            focusedMs: 60_000,
            date: civil(9),
            offsetMinutes: 0,
          },
        ],
      },
    ],
    focusTombstones: [
      { sessionId: 'removed', deletedAt: base.exportedAt, revision: 1 },
    ],
    focusCycle: { completedFocusSessions: 1, pendingBreak: 'short' },
    focusCueSettings: {
      revision: 1,
      focusEnabled: true,
      breakEnabled: false,
      focusSound: 'bell',
      breakSound: null,
      volume: 37,
    },
    durationGoals: [
      {
        id: id(9),
        revision: 1,
        from: civil(8),
        until: civil(11),
        enabled: true,
        targetMinutes: 15,
      },
    ],
  },
};

// Reference projection over the three explicit closed sample dates. The
// production reports keep their verified v2 rules.
export function fixtureResults(model: Mixed) {
  const { base, extensions: e } = model;
  const time = new Map<LocalDate, number>();
  let pomodoros = 0;
  const credit = (date: LocalDate, milliseconds: number) =>
    time.set(date, (time.get(date) ?? 0) + milliseconds);
  for (const session of base.sessions) {
    if (e.focusTombstones.some((row) => row.sessionId === session.id)) continue;
    if (session.type === 'timer' && session.status === 'completed') pomodoros++;
    const evidence = e.focusEvidence.find(
      (row) => row.sessionId === session.id,
    );
    if (evidence)
      for (const segment of evidence.segments)
        credit(segment.date, segment.focusedMs);
    else if (countsTowardFocusedTime(session))
      credit(session.completionLocalDate, session.actualDurationSeconds * 1000);
  }
  const days = [civil(8), civil(9), civil(10)].flatMap((date) => {
    const goal = e.durationGoals.find(
      (row) =>
        row.enabled && row.from <= date && (!row.until || date < row.until),
    );
    return goal
      ? [
          {
            ms: time.get(date) ?? 0,
            met: (time.get(date) ?? 0) >= goal.targetMinutes * 60_000,
          },
        ]
      : [];
  });
  const walk = base.habits.find((habit) => habit.id === 'walk')!;
  const weekly = e.habitRules.find((rule) => rule.habitId === walk.id)!;
  if (weekly.schedule.kind !== 'flexible-weekly')
    throw new Error('Fixture rule required');
  const startDay = base.settings.workspace?.weekStartsOn ?? 6;
  const anchor = civil(14);
  const from = addCalendarDays(
    anchor,
    -((weekdayOf(anchor) + 7 - startDay) % 7),
  );
  const next = addCalendarDays(from, 7);
  const fullyCovered =
    from >= weekly.from &&
    next <= civil(16) &&
    Array.from({ length: 7 }, (_, index) =>
      habitActivityOn(walk, addCalendarDays(from, index)),
    ).every((activity) => activity === 'active');
  const completed = new Set(
    base.completions
      .filter(
        (row) =>
          row.habitId === walk.id &&
          row.scheduledDate >= from &&
          row.scheduledDate < next,
      )
      .map((row) => row.scheduledDate),
  ).size;
  return {
    flexibleClosedWeek: fullyCovered
      ? {
          from,
          completed,
          target: weekly.schedule.days,
          achieved: completed >= weekly.schedule.days,
        }
      : null,
    dateCredits: [...time].sort(([a], [b]) => a.localeCompare(b)),
    pomodoros,
    taskCount: new Set(
      e.taskCompletionEvents
        .filter((row) => row.transition === 'completed')
        .map((row) => row.taskId),
    ).size,
    measured: e.habitDayTotals.map((row) => {
      const target = e.habitRules.find((rule) => rule.id === row.ruleId)!
        .target!.value;
      return {
        date: row.date,
        actual: row.total,
        target,
        done: row.total >= target,
      };
    }),
    completedGoalDays: days.filter((day) => day.met).length,
    eligibleGoalDays: days.length,
    averageMs: days.length
      ? days.reduce((sum, day) => sum + day.ms, 0) / days.length
      : null,
  };
}
