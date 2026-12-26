import { describe, expect, it } from 'vitest';
import { isLocalDate, type LocalDate } from '../../../core/clock/local-date';
import type {
  Habit,
  HabitCompletion,
  HabitSchedule,
} from '../../../core/domain/workspace-records';
import {
  binaryHistory,
  historyDay,
  monthDate,
  monthDays,
} from './binary-habit-history';

function day(value: string): LocalDate {
  if (!isLocalDate(value)) throw new Error('Invalid fixture date');
  return value;
}

const instant = '2026-03-09T10:00:00.000Z' as Habit['createdAt'];
const habit: Habit = {
  id: 'habit',
  name: 'Reading',
  description: null,
  startDate: day('2026-03-06'),
  status: 'active',
  archivedAt: null,
  archivePeriods: [],
  createdAt: instant,
  updatedAt: instant,
  deletedAt: null,
  deletedLocalDate: null,
};

function schedule(
  weekdays: HabitSchedule['weekdays'],
  from = '2026-03-06',
  until?: string,
): HabitSchedule {
  return {
    id: from,
    habitId: habit.id,
    weekdays,
    effectiveFrom: day(from),
    effectiveTo: until ? day(until) : null,
    createdAt: instant,
  };
}

function done(...values: string[]): HabitCompletion[] {
  return values.map((value) => ({
    id: value,
    habitId: habit.id,
    habitNameSnapshot: habit.name,
    scheduledDate: day(value),
    completedAt: instant,
  }));
}

const daily: HabitSchedule['weekdays'] = [0, 1, 2, 3, 4, 5, 6];

describe('binary habit history', () => {
  it('keeps an open today out of misses and updates current and longest after a correction', () => {
    const history = {
      habit,
      schedules: [schedule(daily)],
      completions: done('2026-03-06', '2026-03-08'),
    };
    expect(binaryHistory(history, day('2026-03-09'))).toEqual({
      current: 1,
      longest: 1,
      eligible: 3,
      completed: 2,
      partial: false,
    });
    history.completions.push(...done('2026-03-07', '2026-03-09'));
    expect(binaryHistory(history, day('2026-03-09'))).toMatchObject({
      current: 4,
      longest: 4,
      eligible: 4,
      completed: 4,
    });
    history.completions.splice(0, 1);
    expect(binaryHistory(history, day('2026-03-09'))).toMatchObject({
      current: 3,
      longest: 3,
    });
  });

  it('carries across unscheduled weekdays and contiguous schedule edits without retroactive eligibility', () => {
    const history = {
      habit,
      schedules: [
        schedule([5], '2026-03-06', '2026-03-09'),
        schedule([1, 3], '2026-03-09'),
      ],
      completions: done('2026-03-06', '2026-03-07', '2026-03-09'),
    };
    expect(binaryHistory(history, day('2026-03-11'))).toEqual({
      current: 2,
      longest: 2,
      eligible: 2,
      completed: 2,
      partial: false,
    });
    expect(
      historyDay(history, day('2026-03-07'), day('2026-03-11'), true),
    ).toBe('retainedDate');
    expect(
      historyDay(history, day('2026-03-10'), day('2026-03-11'), false),
    ).toBe('rest');
    expect(binaryHistory(history, day('2026-03-12')).current).toBe(0);
  });

  it('uses tracking start and archive boundaries without counting inactive days as misses', () => {
    const history = {
      habit: {
        ...habit,
        archivePeriods: [{ from: day('2026-03-08'), until: day('2026-03-10') }],
      },
      schedules: [schedule(daily)],
      completions: done('2026-03-05', '2026-03-07', '2026-03-09', '2026-03-10'),
    };
    expect(binaryHistory(history, day('2026-03-11'))).toEqual({
      current: 1,
      longest: 1,
      eligible: 3,
      completed: 2,
      partial: false,
    });
    expect(binaryHistory(history, day('2026-03-09')).current).toBe(0);
    expect(
      historyDay(history, day('2026-03-05'), day('2026-03-11'), true),
    ).toBe('beforeTracking');
    expect(
      historyDay(history, day('2026-03-09'), day('2026-03-11'), true),
    ).toBe('inactiveDate');
    expect(
      historyDay(history, day('2026-03-12'), day('2026-03-11'), false),
    ).toBe('futureDate');
  });

  it('keeps unrecorded schedule intervals unknown until a verified miss bounds the current streak', () => {
    const history = {
      habit,
      schedules: [
        schedule(daily, '2026-03-06', '2026-03-07'),
        schedule(daily, '2026-03-09'),
      ],
      completions: done('2026-03-06', '2026-03-08', '2026-03-09'),
    };
    expect(binaryHistory(history, day('2026-03-10'))).toEqual({
      current: null,
      longest: 1,
      eligible: 2,
      completed: 2,
      partial: true,
    });
    expect(
      historyDay(history, day('2026-03-08'), day('2026-03-10'), true),
    ).toBe('unknownDate');
    expect(binaryHistory(history, day('2026-03-11')).current).toBe(0);
  });

  it('uses civil dates across leap years, year changes and DST', () => {
    expect(monthDate(day('2024-01-31'), 1)).toBe('2024-02-29');
    expect(monthDate(day('2026-12-31'), 1)).toBe('2027-01-31');
    expect(monthDate(day('9999-12-31'), 1)).toBeNull();
    expect(monthDays(day('9999-12-31'))).toHaveLength(31);
    expect(monthDays(day('2026-03-08'))).toContain('2026-03-09');
    expect(monthDays(day('2026-03-08'))).toHaveLength(31);
  });
});
