import { expect, it } from 'vitest';
import { isLocalDate, toIsoInstant } from '../../../core/clock/local-date';
import type {
  HabitHistory,
  ScheduledHabit,
} from '../application/habits.service';
import { habitStatistics } from './habit-statistics';

function date(value: string) {
  if (!isLocalDate(value)) throw new Error('Invalid test date');
  return value;
}

it('averages covered closed flexible weeks, caps overachievement, and keeps the current streak separate', () => {
  const start = date('2026-12-05');
  const today = date('2026-12-20');
  const now = toIsoInstant(new Date(start));
  const history: HabitHistory = {
    habit: {
      id: 'habit',
      name: 'Study',
      description: null,
      status: 'active',
      startDate: start,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
      deletedLocalDate: null,
      archivedAt: null,
      archivePeriods: [],
    },
    schedules: [],
    completions: [],
    rules: [
      {
        id: 'rule',
        habitId: 'habit',
        revision: 1,
        from: start,
        until: null,
        kind: 'binary',
        target: null,
        schedule: { kind: 'flexible-weekly', days: 2 },
      },
    ],
  };
  const successful = new Set([
    '2026-12-05',
    '2026-12-06',
    '2026-12-07',
    '2026-12-12',
    '2026-12-19',
    '2026-12-20',
  ]);
  const day = (value: string) =>
    ({ done: successful.has(value) }) as ScheduledHabit;
  expect(habitStatistics(history, today, 6, day)).toMatchObject({
    weekly: true,
    eligible: 2,
    completed: 1,
    attainment: 0.75,
    longest: 1,
    current: 1,
  });

  const original = history.rules![0];
  history.rules = [
    { ...original, until: date('2026-12-07') },
    {
      ...original,
      id: 'changed',
      from: date('2026-12-07'),
      schedule: { kind: 'flexible-weekly', days: 3 },
    },
  ];
  expect(habitStatistics(history, today, 6, day)).toMatchObject({
    weekly: true,
    eligible: 2,
    completed: 1,
    attainment: 2 / 3,
    partial: false,
  });

  history.rules![1].schedule = { kind: 'flexible-weekly', days: 5 };
  successful.add('2026-12-08');
  expect(habitStatistics(history, date('2026-12-12'), 6, day)).toMatchObject({
    eligible: 1,
    completed: 0,
    attainment: 0.8,
  });
  successful.delete('2026-12-08');
  expect(habitStatistics(history, date('2026-12-12'), 6, day).attainment).toBe(
    0.6,
  );
  expect(habitStatistics(history, date('2026-12-14'), 1, day).attainment).toBe(
    0.4,
  );
  history.rules![1].schedule = { kind: 'flexible-weekly', days: 2 };
  expect(habitStatistics(history, date('2026-12-12'), 6, day).attainment).toBe(
    1,
  );
  expect(
    habitStatistics(history, date('2026-12-11'), 6, day).attainment,
  ).toBeNull();
});
