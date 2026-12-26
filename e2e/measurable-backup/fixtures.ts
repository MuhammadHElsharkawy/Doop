import {
  isIsoInstant,
  isLocalDate,
  type LocalDate,
} from '../../src/app/core/clock/local-date';
import type { Habit } from '../../src/app/core/domain/workspace-records';
import { defaultFocusSettings } from '../../src/app/features/focus/domain/focus-settings';
import type { BackupV3 } from './contract';

export function day(value: string): LocalDate {
  if (!isLocalDate(value)) throw new Error('Invalid fixture day');
  return value;
}

const at = '2026-03-09T12:00:00.000Z';
const startedAt = '2026-03-09T11:59:00.000Z';
if (!isIsoInstant(at) || !isIsoInstant(startedAt))
  throw new Error('Invalid fixture instant');

const starts = day('2026-03-06');
const sunday = day('2026-03-08');
const habit: Habit = {
  id: 'reading',
  name: 'Reading',
  description: 'Measured reading',
  startDate: starts,
  status: 'active',
  archivedAt: null,
  archivePeriods: [],
  createdAt: at,
  updatedAt: at,
  deletedAt: null,
  deletedLocalDate: null,
};

export const fixture: BackupV3 = {
  format: 'doop-backup',
  version: 3,
  workspace: { id: 'workspace-fixture', generation: 8, revision: 21 },
  base: {
    format: 'doop-backup',
    version: 2,
    exportedAt: at,
    tasks: [
      {
        id: 'task',
        title: 'Preserved task',
        priority: 'high',
        status: 'completed',
        dueDate: starts,
        expectedSessions: 2,
        createdAt: at,
        updatedAt: at,
        deletedAt: at,
        completedAt: at,
      },
    ],
    habits: [habit, { ...habit, id: 'walk', name: 'Walk', description: null }],
    schedules: [
      {
        id: 'prior',
        habitId: 'reading',
        effectiveFrom: starts,
        effectiveTo: sunday,
        weekdays: [5, 6],
        createdAt: at,
      },
      {
        id: 'current',
        habitId: 'reading',
        effectiveFrom: sunday,
        effectiveTo: null,
        weekdays: [0, 1],
        createdAt: at,
      },
      {
        id: 'walk-schedule',
        habitId: 'walk',
        effectiveFrom: starts,
        effectiveTo: null,
        weekdays: [0, 1, 2, 3, 4, 5, 6],
        createdAt: at,
      },
    ],
    completions: ['2026-03-06', '2026-03-07'].map((date) => ({
      id: 'walk-' + date,
      habitId: 'walk',
      habitNameSnapshot: 'Walk',
      scheduledDate: day(date),
      completedAt: at,
    })),
    sessions: [
      {
        id: 'focus',
        type: 'stopwatch',
        status: 'completed',
        taskId: 'task',
        taskTitleSnapshot: 'Preserved task',
        plannedDurationSeconds: null,
        actualDurationSeconds: 60,
        startedAt,
        endedAt: at,
        completionLocalDate: day('2026-03-09'),
        completionTimezoneOffsetMinutes: 0,
      },
    ],
    settings: {
      preferences: { appearance: 'dark', theme: 'rose', language: 'ar' },
      workspace: { ...defaultFocusSettings, weekStartsOn: 1 },
    },
  },
  targets: [
    {
      id: 'target-a',
      habitId: 'reading',
      from: starts,
      revision: 1,
      unit: { id: 'pages', label: '\u0635\u0641\u062d\u0627\u062a' },
      target: 20_000,
    },
    {
      id: 'target-b',
      habitId: 'reading',
      from: sunday,
      revision: 2,
      unit: { id: 'pages', label: '\u0635\u0641\u062d\u0627\u062a' },
      target: 25_000,
    },
  ],
  totals: [
    {
      id: 'amount-a',
      habitId: 'reading',
      date: starts,
      targetId: 'target-a',
      total: 20_500,
      revision: 2,
    },
    {
      id: 'amount-b',
      habitId: 'reading',
      date: day('2026-03-07'),
      targetId: 'target-a',
      total: 19_750,
      revision: 1,
    },
    {
      id: 'amount-c',
      habitId: 'reading',
      date: sunday,
      targetId: 'target-b',
      total: 28_125,
      revision: 4,
    },
  ],
};
