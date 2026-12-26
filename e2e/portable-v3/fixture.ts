import { addCalendarDays } from '../../src/app/core/clock/local-date';
import {
  habitActivityOn,
  weekdayOf,
} from '../../src/app/core/domain/habit-history';
import { day } from '../measurable-backup/fixtures';
import {
  fixtureResults,
  mixedFixture,
} from '../read-only-recovery/mixed-fixture';
import type { Mixed } from '../read-only-recovery/mixed-contract';

export function mixedWorkspace(extraTasks = 0, titleLength = 0): Mixed {
  const model = structuredClone(mixedFixture);
  const { base, extensions } = model;
  extensions.durationGoals.push({
    id: '00000000-0000-4000-8000-000000000301',
    revision: 2,
    from: day('2026-03-11'),
    until: null,
    enabled: true,
    targetMinutes: 120,
  });
  const stamp = base.tasks[0].completedAt!;
  const pending = base.tasks[1];
  const reopened = { ...pending, id: 'reopened', title: 'Reopened task' };
  const completed = { ...base.tasks[0], id: 'completed', deletedAt: null };
  base.tasks.push(reopened, completed);
  extensions.taskOrders
    .find((row) => row.group === 'pending')!
    .ids.unshift(reopened.id);
  extensions.taskOrders
    .find((row) => row.group === 'completed')!
    .ids.push(completed.id);
  const event = extensions.taskCompletionEvents[0];
  extensions.taskCompletionEvents.push(
    {
      ...event,
      id: '00000000-0000-4000-8000-000000000101',
      taskId: reopened.id,
    },
    {
      ...event,
      id: '00000000-0000-4000-8000-000000000102',
      taskId: reopened.id,
      sequence: 2,
      transition: 'reopened',
    },
    {
      ...event,
      id: '00000000-0000-4000-8000-000000000103',
      taskId: completed.id,
    },
  );
  for (let index = 0; index < extraTasks; index++) {
    const id = 'synthetic-' + index;
    base.tasks.push({
      ...pending,
      id,
      title: id + ' ' + 'x'.repeat(titleLength),
    });
    extensions.taskOrders[0].ids.push(id);
  }
  const template = base.habits[0];
  const date = day('2026-03-09');
  const daily = [0, 1, 2, 3, 4, 5, 6] as const;
  const added = [
    {
      id: 'daily-binary',
      kind: 'binary',
      schedule: { kind: 'daily' },
      days: [...daily],
      target: null,
    },
    {
      id: 'weekday-binary',
      kind: 'binary',
      schedule: { kind: 'weekdays', days: [1, 3] },
      days: [1, 3],
      target: null,
    },
    {
      id: 'daily-measurable',
      kind: 'measurable',
      schedule: { kind: 'daily' },
      days: [...daily],
      target: { value: 1250, unit: { id: 'litres', label: 'L' } },
    },
  ] satisfies (Pick<
    Mixed['extensions']['habitRules'][number],
    'kind' | 'schedule' | 'target'
  > & { id: string; days: Mixed['base']['schedules'][number]['weekdays'] })[];
  added.forEach(({ id, kind, schedule, days, target }, index) => {
    base.habits.push({ ...template, id, name: id, startDate: date });
    base.schedules.push({
      id: id + '-schedule',
      habitId: id,
      effectiveFrom: date,
      effectiveTo: null,
      weekdays: days,
      createdAt: stamp,
    });
    extensions.habitOrder!.ids.push(id);
    const ruleId = '00000000-0000-4000-8000-00000000020' + index;
    extensions.habitRules.push({
      id: ruleId,
      habitId: id,
      revision: 1,
      from: date,
      until: null,
      kind,
      schedule,
      target,
    });
    if (kind === 'binary') {
      for (const completedDay of [date, addCalendarDays(date, index ? 2 : 1)]) {
        base.completions.push({
          id: id + '-' + completedDay,
          habitId: id,
          habitNameSnapshot: id,
          scheduledDate: completedDay,
          completedAt: stamp,
        });
      }
    } else {
      extensions.habitDayTotals.push({
        id: '00000000-0000-4000-8000-000000000203',
        habitId: id,
        date,
        epoch: 0,
        ruleId,
        revision: 2,
        total: 1525,
      });
    }
  });
  const pomodoro = base.sessions.find(({ id }) => id === 'pomodoro')!;
  pomodoro.taskId = pending.id;
  pomodoro.taskTitleSnapshot = pending.title;
  return model;
}

// These are fixture projections for explicit closed dates, not production queries.
export function metrics(model: Mixed) {
  const result = fixtureResults(model);
  const { base, extensions } = model;
  const streaks = ['daily-binary', 'weekday-binary', 'daily-measurable'].map(
    (id) => {
      const habit = base.habits.find((row) => row.id === id)!;
      const rule = extensions.habitRules.find((row) => row.habitId === id)!;
      let current = 0;
      let longest = 0;
      const end = day('2026-03-11');
      for (let date = rule.from; date <= end; date = addCalendarDays(date, 1)) {
        if (
          habitActivityOn(habit, date) !== 'active' ||
          (rule.schedule.kind === 'weekdays' &&
            !rule.schedule.days.includes(weekdayOf(date)))
        )
          continue;
        const done = rule.target
          ? extensions.habitDayTotals.some(
              (total) =>
                total.habitId === id &&
                total.date === date &&
                total.total >= rule.target!.value,
            )
          : base.completions.some(
              (completion) =>
                completion.habitId === id && completion.scheduledDate === date,
            );
        current = done ? current + 1 : 0;
        longest = Math.max(current, longest);
      }
      return { id, current, longest };
    },
  );
  return {
    ...result,
    measured: [...result.measured].sort(
      (a, b) => a.date.localeCompare(b.date) || a.target - b.target,
    ),
    streaks,
    manualOrder: [...extensions.taskOrders].sort((a, b) =>
      a.group.localeCompare(b.group),
    ),
    binaryHistory: base.completions
      .map((row) => [row.habitId, row.scheduledDate].join('/'))
      .sort(),
    taskAssignments: base.sessions
      .map((row) => [row.id, row.taskId])
      .sort(([a], [b]) => String(a).localeCompare(String(b))),
    achievementRate: result.completedGoalDays / result.eligibleGoalDays,
    averageFocusedHours:
      result.averageMs === null ? null : result.averageMs / 3_600_000,
  };
}
