import { describe, expect, it } from 'vitest';
import {
  isLocalDate,
  projectLocalDate,
  toIsoInstant,
} from '../../../core/clock/local-date';
import type {
  FocusSession,
  Habit,
  Task,
} from '../../../core/domain/workspace-records';
import { dailyFocus } from '../../../core/domain/focus-metrics';
import {
  buildProgress,
  durationGoalMetrics,
  reportPeriod,
  comparisonRange,
  adjacentPeriod,
  trendPage,
  trendRows,
  type ReportRecords,
} from './progress-report';

const day = (value: string) => {
  if (!isLocalDate(value)) throw new Error(value);
  return value;
};
const today = day('2026-03-11');
const at = toIsoInstant(new Date(2026, 2, 10, 23, 45));
const completed: Task = {
  id: 'deleted',
  title: 'Completed earlier',
  createdAt: at,
  updatedAt: at,
  status: 'completed',
  completedAt: at,
  deletedAt: at,
  dueDate: today,
  priority: 'medium',
  expectedSessions: null,
};
const habit: Habit = {
  id: 'habit',
  name: 'Walk',
  description: null,
  createdAt: at,
  updatedAt: at,
  startDate: day('2026-03-06'),
  status: 'active',
  archivePeriods: [{ from: day('2026-03-08'), until: day('2026-03-09') }],
  archivedAt: null,
  deletedAt: at,
  deletedLocalDate: day('2026-03-11'),
};
const session: FocusSession = {
  id: 'timer',
  type: 'timer',
  status: 'completed',
  startedAt: at,
  endedAt: at,
  taskId: null,
  taskTitleSnapshot: null,
  plannedDurationSeconds: 1500,
  actualDurationSeconds: 1500,
  completionLocalDate: today,
  completionTimezoneOffsetMinutes: -120,
};

describe('Progress selectors', () => {
  it('keeps binary history and reports the flexible boundary week separately', () => {
    const range = { from: day('2026-03-06'), through: day('2026-03-10') };
    const records: ReportRecords = {
      tasks: [],
      habits: [habit],
      sessions: [],
      completions: [],
      schedules: [
        {
          id: 'schedule',
          habitId: habit.id,
          weekdays: [0, 1, 2, 3, 4, 5, 6],
          effectiveFrom: habit.startDate,
          effectiveTo: null,
          createdAt: at,
        },
      ],
      habitRules: [
        {
          id: 'rule',
          habitId: habit.id,
          revision: 1,
          from: day('2026-03-09'),
          until: null,
          kind: 'binary',
          schedule: { kind: 'flexible-weekly', days: 3 },
          target: null,
        },
      ],
    };
    expect(buildProgress(records, range, today)).toMatchObject({
      uncertainHabits: 0,
      habitRate: 0,
      habitScheduled: 2,
      habits: [{ partialWeeks: [{ target: 3, count: 0 }] }],
    });
    expect(
      buildProgress(records, { ...range, through: day('2026-03-07') }, today),
    ).toMatchObject({
      uncertainHabits: 0,
      habitRate: 0,
      habitScheduled: 2,
    });
  });
  it('keeps a legacy multi-day aggregate on its recorded end date without inventing a split', () => {
    const first = day('2026-03-07');
    const last = day('2026-03-09');
    const range = { from: first, through: last };
    const acrossDst: FocusSession = {
      ...session,
      taskId: 'deleted',
      taskTitleSnapshot: completed.title,
      startedAt: toIsoInstant(new Date('2026-03-08T04:45:00Z')),
      endedAt: toIsoInstant(new Date('2026-03-09T04:15:00Z')),
      completionLocalDate: last,
      completionTimezoneOffsetMinutes: 240,
      plannedDurationSeconds: 1800,
      actualDurationSeconds: 1800,
    };
    const records = {
      tasks: [],
      habits: [],
      schedules: [],
      completions: [],
      sessions: [
        acrossDst,
        {
          ...acrossDst,
          id: 'older-partial',
          status: 'partial' as const,
          actualDurationSeconds: 900,
        },
      ],
    };
    const report = buildProgress(records, range, last);
    expect(
      trendRows(report, range).map(({ focusSeconds, timers, habitRate }) => [
        focusSeconds,
        timers,
        habitRate,
      ]),
    ).toEqual([
      [0, 0, null],
      [0, 0, null],
      [1800, 1, null],
    ]);
    expect(report).toMatchObject({
      focusSeconds: 1800,
      timers: 1,
      stopwatches: 0,
    });
    expect(dailyFocus(records.sessions, last)).toEqual({
      seconds: 1800,
      count: 1,
    });
    expect(dailyFocus(records.sessions, first)).toEqual({
      seconds: 0,
      count: 0,
    });
  });

  it('does not build date labels outside the supported local year range', () => {
    const date = new Date(2000, 0, 1);
    for (const year of [-1, 10000]) {
      date.setFullYear(year);
      expect(projectLocalDate(date)).toBeUndefined();
    }
    date.setFullYear(9999);
    expect(projectLocalDate(date)).toBe('9999-01-01');
  });
  it('uses inclusive calendar dates and bounds each trend page across a DST week', () => {
    expect(reportPeriod('week', today, '', '')).toEqual({
      from: '2026-03-07',
      through: today,
    });
    expect(reportPeriod('week', today, '', '', 1)).toEqual({
      from: '2026-03-09',
      through: today,
    });
    expect(reportPeriod('month', today, '', '')).toEqual({
      from: '2026-03-01',
      through: today,
    });
    expect(
      reportPeriod('custom', today, '2026-03-10', '2026-03-12'),
    ).toBeNull();
    expect(
      reportPeriod('custom', today, '2026-03-11', '2026-03-10'),
    ).toBeNull();
    expect(trendPage({ from: day('2026-01-01'), through: today }, 2)).toEqual({
      from: '2026-01-01',
      through: '2026-01-10',
    });
  });

  it('compares equivalent closed days and does not navigate into the future', () => {
    const range = reportPeriod('week', today, '', '', 6)!;
    expect(comparisonRange('week', range, today, 6)).toEqual({
      current: { from: '2026-03-07', through: '2026-03-10' },
      previous: { from: '2026-02-28', through: '2026-03-03' },
    });
    expect(
      reportPeriod(
        'week',
        today,
        '',
        '',
        6,
        adjacentPeriod('week', today, 6, 1),
      ),
    ).toBeNull();
  });

  it('withholds comparisons for an open day and a previous month without matching elapsed days', () => {
    const march = day('2026-03-30');
    expect(
      comparisonRange('today', { from: march, through: march }, march, 6),
    ).toBeNull();
    expect(
      comparisonRange(
        'month',
        { from: day('2026-03-01'), through: march },
        march,
        6,
      ),
    ).toBeNull();
    expect(
      comparisonRange(
        'custom',
        { from: day('2026-03-28'), through: march },
        march,
        6,
      ),
    ).toEqual({
      current: { from: '2026-03-28', through: '2026-03-29' },
      previous: { from: '2026-03-26', through: '2026-03-27' },
    });
  });

  it('weights binary habits equally and excludes an unfinished occurrence today', () => {
    const daily = {
      ...habit,
      id: 'daily',
      deletedAt: null,
      deletedLocalDate: null,
      archivePeriods: [],
    };
    const weekly = { ...daily, id: 'selected' };
    const records = {
      tasks: [],
      sessions: [],
      habits: [daily, weekly],
      schedules: [
        {
          id: 'daily',
          habitId: daily.id,
          effectiveFrom: daily.startDate,
          effectiveTo: null,
          weekdays: [0, 1, 2, 3, 4, 5, 6] as (0 | 1 | 2 | 3 | 4 | 5 | 6)[],
          createdAt: at,
        },
        {
          id: 'selected',
          habitId: weekly.id,
          effectiveFrom: weekly.startDate,
          effectiveTo: null,
          weekdays: [0] as (0 | 1 | 2 | 3 | 4 | 5 | 6)[],
          createdAt: at,
        },
      ],
      completions: [
        {
          id: 'known',
          habitId: weekly.id,
          habitNameSnapshot: weekly.name,
          scheduledDate: day('2026-03-08'),
          completedAt: at,
        },
      ],
    };
    const report = buildProgress(
      records,
      { from: day('2026-03-07'), through: today },
      today,
    );
    expect(report.habitRate).toBe(0.5);
    expect(report.habitScheduled).toBe(5);
    const incomplete = buildProgress(
      {
        ...records,
        schedules: records.schedules.map((schedule) =>
          schedule.habitId === daily.id
            ? { ...schedule, effectiveFrom: day('2026-03-09') }
            : schedule,
        ),
      },
      { from: day('2026-03-07'), through: today },
      today,
    );
    expect(incomplete).toMatchObject({
      habitRate: 1,
      uncertainHabits: 1,
      habitScheduled: 1,
    });
    expect(
      trendRows(report, { from: today, through: today })[0]?.scheduled,
    ).toBe(0);
  });

  it('counts stored focus dates, task completion dates, and effective habit occurrences', () => {
    const records: ReportRecords = {
      taskEvents: [
        {
          id: 'finished',
          taskId: completed.id,
          date: day('2026-03-10'),
          at,
          offsetMinutes: 0,
          sequence: 1,
          transition: 'completed',
        },
      ],
      tasks: [
        completed,
        {
          ...completed,
          id: 'overdue',
          status: 'pending',
          completedAt: null,
          deletedAt: null,
          dueDate: day('2026-03-10'),
        },
        {
          ...completed,
          id: 'undated',
          status: 'pending',
          completedAt: null,
          deletedAt: null,
          dueDate: null,
        },
      ],
      habits: [
        habit,
        { ...habit, id: 'uncertain', deletedLocalDate: 'unknown' },
      ],
      schedules: [
        {
          id: 'original',
          habitId: habit.id,
          effectiveFrom: habit.startDate,
          effectiveTo: day('2026-03-09'),
          weekdays: [5, 0],
          createdAt: at,
        },
        {
          id: 'edited',
          habitId: habit.id,
          effectiveFrom: day('2026-03-09'),
          effectiveTo: null,
          weekdays: [1, 3],
          createdAt: at,
        },
        {
          id: 'legacy',
          habitId: 'uncertain',
          effectiveFrom: habit.startDate,
          effectiveTo: null,
          weekdays: [1],
          createdAt: at,
        },
      ],
      completions: ['2026-03-06', '2026-03-08', '2026-03-10'].map((date) => ({
        id: date,
        habitId: habit.id,
        scheduledDate: day(date),
        habitNameSnapshot: 'Original name',
        completedAt: at,
      })),
      sessions: [
        session,
        {
          ...session,
          id: 'watch',
          type: 'stopwatch',
          plannedDurationSeconds: null,
          actualDurationSeconds: 60,
        },
        {
          ...session,
          id: 'short-watch',
          type: 'stopwatch',
          plannedDurationSeconds: null,
          actualDurationSeconds: 30,
        },
        {
          ...session,
          id: 'partial',
          status: 'partial',
          actualDurationSeconds: 10,
        },
      ],
    };
    const range = { from: day('2026-03-06'), through: today };
    const report = buildProgress(records, range, today);
    expect(report).toMatchObject({
      focusSeconds: 1560,
      timers: 1,
      stopwatches: 1,
      tasksCompleted: 1,
      pending: 2,
      overdue: 1,
      currentCompleted: 0,
      habitScheduled: 2,
      habitCompleted: 1,
      uncertainHabits: 1,
    });
    expect(report.completedTaskHistory[0]?.date).toBe('2026-03-10');
    expect(report.recent).toHaveLength(1);
    expect(report.habits[0]?.recentScheduled).toHaveLength(1);
    const trends = trendRows(report, range);
    expect(trends.find(({ date }) => date === today)).toMatchObject({
      focusSeconds: 1560,
      scheduled: 0,
    });
    expect(trends.reduce((sum, row) => sum + row.completed, 0)).toBe(
      report.habitCompleted,
    );
    expect(
      buildProgress(
        { ...records, sessions: [records.sessions[1]] },
        range,
        today,
      ).focusSeconds,
    ).toBe(60);
  });

  it('deduplicates completed task events by range and by day while keeping reopened and deleted activity', () => {
    const a = day('2026-03-07');
    const b = day('2026-03-08');
    const records: ReportRecords = {
      tasks: [{ ...completed, status: 'pending', completedAt: null }],
      habits: [],
      sessions: [],
      schedules: [],
      completions: [],
      taskEvents: [a, a, a, a, b, b].map((date, i) => ({
        id: String(i),
        taskId: completed.id,
        date,
        at: toIsoInstant(new Date(date + 'T12:00Z')),
        offsetMinutes: 0,
        sequence: i + 1,
        transition: i % 2 === 0 ? 'completed' : 'reopened',
      })),
    };
    for (const period of ['today', 'week', 'month', 'custom'] as const) {
      const window = reportPeriod(period, today, a, b, 6, b);
      if (!window) throw new Error('Fixture range unavailable');
      expect(buildProgress(records, window, today).tasksCompleted).toBe(1);
    }
    const range = { from: a, through: b };
    expect(
      trendRows(buildProgress(records, range, today), range).map(
        (row) => row.tasksCompleted,
      ),
    ).toEqual([1, 1]);
    const legacy = buildProgress(
      { ...records, tasks: [completed], taskEvents: [] },
      { from: day('2026-03-10'), through: today },
      today,
    );
    expect(legacy).toMatchObject({ tasksCompleted: 0, missingTasks: true });
  });

  it('credits cross-midnight Interrupted evidence and averages uncapped time on enabled closed goal dates', () => {
    const first = day('2026-03-07');
    const second = day('2026-03-08');
    const disabled = day('2026-03-09');
    const range = { from: first, through: today };
    const records: ReportRecords = {
      tasks: [],
      habits: [],
      schedules: [],
      completions: [],
      sessions: [
        { ...session, status: 'partial', actualDurationSeconds: 3000 },
      ],
      focusEvidence: [
        {
          sessionId: session.id,
          revision: 1,
          kind: 'verified/live',
          segments: [
            {
              date: first,
              from: toIsoInstant(new Date(first + 'T23:40Z')),
              until: toIsoInstant(new Date(second + 'T00:00Z')),
              offsetMinutes: 0,
              focusedMs: 1_200_000,
            },
            {
              date: second,
              from: toIsoInstant(new Date(second + 'T00:10Z')),
              until: toIsoInstant(new Date(second + 'T00:40Z')),
              offsetMinutes: 0,
              focusedMs: 1_800_000,
            },
          ],
        },
      ],
    };
    const report = buildProgress(records, range, today);
    expect(report).toMatchObject({
      focusSeconds: 3000,
      timers: 0,
      legacyFocusSeconds: 0,
    });
    expect([...report.focusMsByDay]).toEqual([
      [first, 1_200_000],
      [second, 1_800_000],
    ]);
    const base = {
      id: 'goal',
      revision: 0,
      enabled: true,
      targetMinutes: 15,
      from: first,
      until: second,
    };
    expect(
      durationGoalMetrics(
        [
          base,
          { ...base, from: second, until: disabled, targetMinutes: 45 },
          { ...base, from: disabled, until: day('2026-03-10'), enabled: false },
          { ...base, from: day('2026-03-10'), until: null },
        ],
        report.verifiedMsByDay,
        range,
        today,
      ),
    ).toEqual({
      eligible: 3,
      achievement: 1 / 3,
      averageSeconds: 1000,
    });
  });

  it('uses exact historical targets, equal habit weights and closed flexible weeks after a clear cutoff', () => {
    const from = day('2026-12-19');
    const change = day('2026-12-23');
    const close = day('2026-12-25');
    const open = day('2026-12-26');
    const end = day('2026-12-27');
    const active = {
      ...habit,
      startDate: from,
      archivePeriods: [],
      deletedAt: null,
      deletedLocalDate: null,
    };
    const daily = { ...active, id: 'daily' };
    const weekly = { ...active, id: 'weekly' };
    const deleted = {
      ...active,
      id: 'deleted',
      deletedAt: at,
      deletedLocalDate: day('2026-12-21'),
    };
    const rule = { revision: 1, until: null, from, target: null };
    const dailyRule = {
      ...rule,
      id: 'daily-base',
      habitId: daily.id,
      kind: 'measurable' as const,
      schedule: { kind: 'daily' as const },
      target: { value: 2000, unit: { id: 'page', label: 'pages' } },
    };
    const weeklyRule = {
      ...rule,
      id: 'weekly-base',
      habitId: weekly.id,
      kind: 'binary' as const,
      schedule: { kind: 'flexible-weekly' as const, days: 2 },
    };
    const records: ReportRecords = {
      habits: [daily, weekly, deleted],
      tasks: [],
      sessions: [],
      schedules: [daily, weekly, deleted].map((habit) => ({
        id: habit.id,
        habitId: habit.id,
        effectiveFrom: from,
        effectiveTo: null,
        createdAt: at,
        weekdays: [0, 1, 2, 3, 4, 5, 6],
      })),
      completions: [
        { habitId: weekly.id, id: 'weekly-1', scheduledDate: from },
        { habitId: weekly.id, id: 'weekly-2', scheduledDate: open },
        { habitId: deleted.id, id: 'deleted-1', scheduledDate: from },
      ].map((row) => ({
        ...row,
        habitNameSnapshot: row.habitId,
        completedAt: at,
      })),
      portableHabits: {
        habitRules: [
          { ...dailyRule, until: change },
          {
            ...dailyRule,
            id: 'daily-next',
            from: change,
            target: { ...dailyRule.target, value: 4000 },
          },
          weeklyRule,
        ],
        habitDayTotals: [
          {
            id: 'daily-cleared',
            date: from,
            ruleId: dailyRule.id,
            epoch: 0,
            total: 2000,
          },
          {
            id: 'daily-partial',
            date: day('2026-12-22'),
            ruleId: dailyRule.id,
            epoch: 1,
            total: 1000,
          },
          {
            id: 'daily-next',
            date: change,
            ruleId: 'daily-next',
            epoch: 1,
            total: 3000,
          },
        ].map((row) => ({ ...row, habitId: daily.id, revision: 1 })),
        habitHistoryEpochs: [
          {
            habitId: daily.id,
            epoch: 1,
            trackingFrom: day('2026-12-22'),
            clearedAt: at,
          },
        ],
        habitIcons: [],
        habitOrder: null,
      },
    };
    const range = { from, through: end };
    const report = buildProgress(records, range, end);
    expect(report.habits.map(({ habit, rate }) => [habit.id, rate])).toEqual([
      [daily.id, 0.25],
      [weekly.id, 0.5],
      [deleted.id, 0.5],
    ]);
    expect(report.habitRate).toBeCloseTo(5 / 12);
    expect(report.habits[1].partialWeeks).toEqual([
      { from: open, through: day('2027-01-01'), count: 1, target: 2 },
    ]);
    expect(
      trendRows(report, { from: close, through: close })[0].habitRate,
    ).toBe(0.25);
    const portable = records.portableHabits;
    if (!portable) throw new Error('Fixture history unavailable');
    const mixed = buildProgress(
      {
        ...records,
        portableHabits: {
          ...portable,
          habitRules: [
            ...portable.habitRules.slice(0, 2),
            { ...weeklyRule, until: change },
            {
              ...weeklyRule,
              id: 'weekly-next',
              from: change,
              schedule: { kind: 'flexible-weekly', days: 3 },
            },
          ],
        },
      },
      range,
      end,
    );
    expect(mixed.uncertainHabits).toBe(0);
    expect(mixed.habits[1]).toMatchObject({
      rate: 1 / 3,
      partialWeeks: [{ target: 3 }],
    });
  });
});
