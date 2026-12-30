import { expect, it } from 'vitest';
import { isLocalDate, toIsoInstant } from '../../../core/clock/local-date';
import type {
  FocusSession,
  Task,
} from '../../../core/domain/workspace-records';
import {
  countTaskSessions,
  isOverdue,
  selectOverviewWorkload,
  selectTasks,
  taskGroup,
  selectTodayTasks,
  validateTaskDraft,
} from './task-rules';

import {
  countDistinctCompletedTasks,
  type TaskEvent,
} from '../../../core/workspace-v6/task-activity';

it('validates editable metadata within portable limits and deduplicates tag lines', () => {
  const fields = {
    title: ' Task ',
    priority: 'medium',
    dueDate: '',
    expectedSessions: '',
    description: ' Notes ',
    tags: 'Work\n Planning\nWork',
  };
  expect(validateTaskDraft(fields)).toMatchObject({
    valid: true,
    draft: { description: 'Notes', tags: ['Work', 'Planning'] },
  });
  expect(
    validateTaskDraft({
      ...fields,
      description: 'a'.repeat(4097),
      tags: 'x'.repeat(65),
    }),
  ).toEqual({ valid: false, invalid: ['description', 'tags'] });
});

it('counts distinct completed tasks in the inclusive event-date range', () => {
  const events = [
    { taskId: 'a', transition: 'completed', date: day('2026-06-01') },
    { taskId: 'a', transition: 'reopened', date: day('2026-06-01') },
    { taskId: 'a', transition: 'completed', date: day('2026-06-02') },
    { taskId: 'b', transition: 'reopened', date: day('2026-06-02') },
    { taskId: 'b', transition: 'completed', date: day('2026-06-03') },
  ] as TaskEvent[];
  expect(
    countDistinctCompletedTasks(events, day('2026-06-01'), day('2026-06-02')),
  ).toBe(1);
  expect(
    countDistinctCompletedTasks(events, day('2026-06-03'), day('2026-06-03')),
  ).toBe(1);
});

function day(value: string) {
  if (!isLocalDate(value)) throw new Error('Invalid fixture date');
  return value;
}
const today = day('2026-06-02');
const now = toIsoInstant(new Date('2026-06-02T12:00:00Z'));
const later = toIsoInstant(new Date('2026-06-03T01:00:00Z'));
const task = (id: string, values: Partial<Task> = {}): Task => ({
  id,
  title: id,
  priority: 'medium',
  dueDate: null,
  expectedSessions: null,
  status: 'pending',
  createdAt: now,
  updatedAt: now,
  completedAt: null,
  deletedAt: null,
  ...values,
});
const yesterday = day('2026-06-01');

it('groups by local day independently of automatic sort and keeps completed separate', () => {
  const rows = [
    task('late', { dueDate: yesterday }),
    task('due', { dueDate: today }),
    task('future', { dueDate: day('2026-06-03') }),
    task('none'),
    task('done', { status: 'completed', completedAt: now, dueDate: yesterday }),
  ];
  for (const sort of ['dueDate', 'priority', 'created'] as const) {
    expect(rows.map((row) => taskGroup(row, today, sort))).toEqual([
      'overdue',
      'today',
      'upcoming',
      'undated',
      'completed',
    ]);
  }
  expect(rows.map((row) => taskGroup(row, today, 'manual'))).toEqual([
    'pending',
    'pending',
    'pending',
    'pending',
    'completed',
  ]);
  expect(taskGroup(rows[1], day('2026-06-03'), 'priority')).toBe('overdue');
});

it('filters and sorts tasks with due dates, priorities, and timestamps', () => {
  const records = [
    task('undated', { priority: 'high', createdAt: later }),
    task('yesterday low', { priority: 'low', dueDate: yesterday }),
    task('yesterday high', { priority: 'high', dueDate: yesterday }),
    task('today', { dueDate: today, updatedAt: later }),
    task('done', { dueDate: today, status: 'completed', completedAt: now }),
    task('deleted', { deletedAt: now }),
  ];
  const ids = (choices: Task[]) => choices.map(({ id }) => id);
  expect(ids(selectTasks(records, today, 'all', 'dueDate'))).toEqual([
    'yesterday high',
    'yesterday low',
    'today',
    'done',
    'undated',
  ]);
  expect(ids(selectTasks(records, today, 'overdue', 'dueDate'))).toEqual([
    'yesterday high',
    'yesterday low',
  ]);
  expect(ids(selectTasks(records, today, 'completed', 'dueDate'))).toEqual([
    'done',
  ]);
  expect(
    selectTasks(records, today, 'pending', 'priority').map(({ id }) => id),
  ).toEqual(['yesterday high', 'undated', 'today', 'yesterday low']);
  expect(selectTasks(records, today, 'all', 'created')[0]?.id).toBe('undated');
  expect(isOverdue(task('due', { dueDate: today }), today)).toBe(false);
  expect(isOverdue(task('due', { dueDate: today }), day('2026-06-03'))).toBe(
    true,
  );
});

it('includes all pending tasks on Overview in priority then due-date order', () => {
  const records = [
    task('overdue low', { dueDate: yesterday, priority: 'low' }),
    task('today high', { dueDate: today, priority: 'high' }),
    task('overdue high', { dueDate: yesterday, priority: 'high' }),
    task('undated high', { priority: 'high' }),
    task('undated low', { priority: 'low' }),
    task('undated medium'),
    task('future', { dueDate: day('2026-06-03'), priority: 'high' }),
    task('completed', {
      status: 'completed',
      completedAt: now,
      dueDate: yesterday,
    }),
  ];
  expect(selectTodayTasks(records, today).map(({ id }) => id)).toEqual([
    'overdue high',
    'today high',
    'future',
    'undated high',
    'undated medium',
    'overdue low',
    'undated low',
  ]);
});

it('uses the Overview pending rows and current local completions regardless of due date', () => {
  const midnight = toIsoInstant(new Date(2026, 5, 2));
  const completed = task('completed', {
    status: 'completed',
    completedAt: midnight,
  });
  const records = [
    task('overdue', { dueDate: yesterday }),
    task('today', { dueDate: today }),
    task('undated'),
    task('future', { dueDate: day('2026-06-03') }),
    completed,
    { ...completed, id: 'late', dueDate: yesterday },
    { ...completed, id: 'early', dueDate: day('2026-06-03') },
    { ...completed, id: 'deleted', deletedAt: now },
    task('removed', { deletedAt: now }),
    {
      ...completed,
      id: 'prior',
      dueDate: today,
      completedAt: toIsoInstant(new Date(2026, 5, 1, 23, 59, 59, 999)),
    },
  ];
  const result = selectOverviewWorkload(records, today);
  expect(result.pending).toEqual(selectTodayTasks(records, today));
  expect(result.totals).toEqual({ completed: 3, total: 7 });
  expect(selectOverviewWorkload(records, day('2026-06-03')).totals).toEqual({
    completed: 0,
    total: 4,
  });
});

it('handles empty, finished and reopened workloads', () => {
  const closed = task('only', {
    status: 'completed',
    completedAt: toIsoInstant(new Date(2026, 5, 2, 12)),
  });
  expect(selectOverviewWorkload([], today).totals).toEqual({
    completed: 0,
    total: 0,
  });
  expect(selectOverviewWorkload([closed], today).totals).toEqual({
    completed: 1,
    total: 1,
  });
  expect(selectOverviewWorkload([task(closed.id)], today).totals).toEqual({
    completed: 0,
    total: 1,
  });
});

it('validates shared TaskForm fields and normalizes Arabic input', () => {
  const input = {
    title: '  Read  ',
    priority: 'medium',
    dueDate: today,
    expectedSessions: '٢',
  };
  expect(validateTaskDraft(input)).toEqual({
    valid: true,
    draft: {
      title: 'Read',
      priority: 'medium',
      dueDate: today,
      expectedSessions: 2,
    },
  });
  expect(
    validateTaskDraft({
      title: ' ',
      priority: '',
      dueDate: '2026-02-30',
      expectedSessions: '1.5',
    }),
  ).toEqual({
    valid: false,
    invalid: ['title', 'priority', 'dueDate', 'expectedSessions'],
  });
  for (const expectedSessions of ['0', '-1', '1e3', '9007199254740992']) {
    expect(validateTaskDraft({ ...input, expectedSessions })).toEqual({
      valid: false,
      invalid: ['expectedSessions'],
    });
  }
  expect(
    validateTaskDraft({ ...input, expectedSessions: '', dueDate: '' }),
  ).toMatchObject({
    valid: true,
    draft: { dueDate: null, expectedSessions: null },
  });
  expect(validateTaskDraft({ ...input, dueDate: '' }, true)).toEqual({
    valid: false,
    invalid: ['dueDate'],
  });
});

it('counts only completed linked focus records', () => {
  const session: FocusSession = {
    id: 'timer',
    taskId: 'read',
    taskTitleSnapshot: 'Read',
    type: 'timer',
    status: 'completed',
    plannedDurationSeconds: 1500,
    actualDurationSeconds: 1500,
    startedAt: toIsoInstant(new Date('2026-06-02T11:35:00Z')),
    endedAt: now,
    completionLocalDate: today,
    completionTimezoneOffsetMinutes: 0,
  };
  expect(
    countTaskSessions([
      session,
      {
        ...session,
        id: 'partial',
        status: 'partial',
        actualDurationSeconds: 5,
      },
      {
        ...session,
        id: 'watch',
        type: 'stopwatch',
        plannedDurationSeconds: null,
      },
      { ...session, id: 'unlinked', taskId: null, taskTitleSnapshot: null },
    ]).get('read'),
  ).toBe(2);
});
