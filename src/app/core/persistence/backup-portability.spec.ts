// @vitest-environment node
import 'fake-indexeddb/auto';
import { expect, it } from 'vitest';
import { toLocalDate, toIsoInstant } from '../clock/local-date';
import { WorkspaceDatabase } from '../database/workspace-database';
import { dailyFocus } from '../domain/focus-metrics';
import { defaultFocusSettings } from '../../features/focus/domain/focus-settings';
import { buildProgress } from '../../features/progress/domain/progress-report';
import { countTaskSessions } from '../../features/tasks/domain/task-rules';
import {
  BackupOutput,
  decodeBackup,
  decodeBackupFile,
  encodeBackup,
  maxBackupBytes,
  maxBackupDepth,
  maxBackupStructure,
  type BackupV2,
} from './backup';
import { WorkspaceRepository } from './workspace.repository';

const at = toIsoInstant(new Date('2026-03-08T00:00:00.000Z'));
const day = toLocalDate(new Date(2026, 2, 8));
const empty: BackupV2 = {
  format: 'doop-backup',
  version: 2,
  exportedAt: at,
  tasks: [],
  habits: [],
  schedules: [],
  completions: [],
  sessions: [],
  settings: {
    preferences: { appearance: 'dark', theme: 'indigo', language: 'ar' },
    workspace: null,
  },
};
const task: BackupV2['tasks'][number] = {
  id: 'task',
  title: 'مراجعة "العربية" \\ 😀',
  dueDate: day,
  expectedSessions: 2,
  priority: 'medium',
  status: 'completed',
  completedAt: at,
  createdAt: at,
  updatedAt: at,
  deletedAt: at,
};
const habit: BackupV2['habits'][number] = {
  id: 'habit',
  name: 'قراءة',
  description: 'تاريخ \ud800',
  startDate: day,
  status: 'active',
  createdAt: at,
  updatedAt: at,
  archivedAt: null,
  archivePeriods: [{ from: day, until: day }],
  deletedAt: at,
  deletedLocalDate: 'unknown',
};
const populated: BackupV2 = {
  ...empty,
  tasks: [task],
  habits: [habit],
  schedules: [
    {
      id: 'schedule',
      habitId: habit.id,
      weekdays: [0, 1, 6],
      effectiveFrom: day,
      effectiveTo: null,
      createdAt: at,
    },
  ],
  completions: [
    {
      id: 'completion',
      habitId: habit.id,
      habitNameSnapshot: habit.name,
      scheduledDate: day,
      completedAt: at,
    },
  ],
  sessions: [
    {
      id: 'session',
      type: 'stopwatch',
      taskId: task.id,
      taskTitleSnapshot: task.title,
      plannedDurationSeconds: null,
      actualDurationSeconds: 60,
      startedAt: toIsoInstant(new Date('2026-03-07T23:59:00.000Z')),
      endedAt: at,
      completionLocalDate: day,
      completionTimezoneOffsetMinutes: 0,
      status: 'completed',
    },
  ],
  settings: {
    ...empty.settings,
    workspace: {
      ...defaultFocusSettings,
      weekStartsOn: 6,
      dailyGoal: 9,
      ambientVolume: 37,
    },
  },
};

it('round-trips reassignment and unlinking while rejecting stale history changes in v5', async () => {
  const source = new WorkspaceDatabase('h5c-history-source');
  const target = new WorkspaceDatabase('h5c-history-target');
  const writer = new WorkspaceRepository(source);
  const reader = new WorkspaceRepository(target);
  const nextTask = {
    ...task,
    id: 'new-task',
    title: 'New task',
    deletedAt: null,
  };
  const completed = populated.sessions[0];
  const interrupted = {
    ...completed,
    id: 'interrupted',
    type: 'timer',
    status: 'partial',
    plannedDurationSeconds: 300,
  } as const;
  const fixture = {
    ...populated,
    tasks: [task, nextTask],
    sessions: [completed, interrupted],
  };
  const period = { from: day, through: day };
  try {
    await writer.replaceWorkspace(fixture);
    const before = await writer.snapshot(at);
    await writer.cycle.save({
      id: 'cycle',
      completedFocusSessions: 1,
      pendingBreak: 'short',
    });
    const { metadata, rows } = await writer.sessions.historySnapshot();
    const original = rows.find(({ id }) => id === completed.id)!;
    expect(
      await writer.sessions.editHistory(original, metadata.generation, {
        taskId: task.id,
      }),
    ).toBe('task-unavailable');
    expect(
      await writer.sessions.editHistory(original, metadata.generation, {
        taskId: nextTask.id,
      }),
    ).toBe('saved');
    expect(
      await writer.sessions.editHistory(
        original,
        metadata.generation,
        'delete',
      ),
    ).toBe('conflict');
    expect(
      await writer.sessions.editHistory(original, metadata.generation, {
        taskId: null,
      }),
    ).toBe('conflict');
    expect(
      await writer.sessions.editHistory(interrupted, metadata.generation + 1, {
        taskId: null,
      }),
    ).toBe('conflict');
    expect(
      await writer.sessions.editHistory(interrupted, metadata.generation, {
        taskId: null,
      }),
    ).toBe('saved');
    const file = await writer.exportBackup(at);
    const decoded = await decodeBackupFile(file);
    if (!decoded.ok) throw new Error(decoded.reason);
    await reader.replaceWorkspace(decoded.backup);
    const restored = await reader.snapshot(at);
    expect(restored).toEqual(await writer.snapshot(at));
    expect(restored.sessions).toEqual([
      { ...interrupted, taskId: null, taskTitleSnapshot: null },
      { ...completed, taskId: nextTask.id, taskTitleSnapshot: nextTask.title },
    ]);
    expect(dailyFocus(restored.sessions, day)).toEqual(
      dailyFocus(fixture.sessions, day),
    );
    expect(buildProgress(restored, period, day)).toEqual(
      buildProgress(before, period, day),
    );
    expect(countTaskSessions(before.sessions)).toEqual(new Map([[task.id, 1]]));
    expect(countTaskSessions(restored.sessions)).toEqual(
      new Map([[nextTask.id, 1]]),
    );
    expect((await writer.focusSnapshot()).cycle).toEqual({
      id: 'cycle',
      completedFocusSessions: 1,
      pendingBreak: 'short',
    });
  } finally {
    source.close();
    target.close();
  }
});

it('rejects a session deletion marker in the published v2 contract', async () => {
  const invalid = {
    ...populated,
    sessions: populated.sessions.map((session) => ({
      ...session,
      deletedAt: at,
    })),
  };
  const result = await decodeBackupFile(new Blob([JSON.stringify(invalid)]));
  expect(result.ok).toBe(false);
});

it.each<[string, BackupV2]>([
  ['empty', empty],
  ['populated', populated],
  [
    'large',
    {
      ...populated,
      tasks: Array.from({ length: 12_000 }, (_, index) => ({
        ...task,
        id: 'task-' + String(index).padStart(5, '0'),
        title: task.title.repeat(4),
        expectedSessions: null,
      })),
      habits: [{ ...habit, description: 'س'.repeat(512 * 1024) }],
    },
  ],
])(
  'exports and restores the %s v5 fixture without changing the source',
  async (name, fixture) => {
    const source = new WorkspaceDatabase('h2b-source-' + name);
    const target = new WorkspaceDatabase('h2b-target-' + name);
    const writer = new WorkspaceRepository(source);
    const reader = new WorkspaceRepository(target);
    try {
      await writer.replaceWorkspace(fixture);
      const runtime = {
        id: 'active',
        sessionId: 'active-timer',
        taskId: null,
        taskTitleSnapshot: null,
        type: 'timer',
        status: 'paused',
        startedAt: at,
        resumedAt: null,
        accumulatedActiveMs: 1000,
        plannedDurationMs: 300_000,
      } as const;
      await writer.activeSession.save(runtime);
      await writer.cycle.save({
        id: 'cycle',
        completedFocusSessions: 2,
        pendingBreak: null,
      });
      const before = await writer.focusSnapshot();
      const file = await writer.exportBackup(at);
      const decoded = await decodeBackupFile(file);
      if (!decoded.ok) throw new Error(decoded.reason);
      await reader.replaceWorkspace(decoded.backup);
      expect(await reader.snapshot(at)).toEqual(fixture);
      expect(await writer.snapshot(at)).toEqual(fixture);
      expect(await writer.focusSnapshot()).toEqual(before);
      expect(await reader.activeSession.get('active')).toBeUndefined();
      expect(await reader.cycle.get('cycle')).toBeUndefined();
      expect((await source.open()).version).toBe(5);
      expect((await target.open()).version).toBe(5);
    } finally {
      source.close();
      target.close();
    }
  },
  30_000,
);

it('accepts exactly 64 MiB of UTF-8 and rejects one more byte', async () => {
  const prefix = encodeBackup({ ...empty, tasks: [{ ...task, title: 'س' }] });
  const padding = maxBackupBytes - new TextEncoder().encode(prefix).length;
  const json = prefix.replace('س', 'س' + 'x'.repeat(padding));
  expect(decodeBackup(json).ok).toBe(true);
  expect(decodeBackup(json + ' ')).toEqual({ ok: false, reason: 'too-large' });
  const legacy = json.replace('"version":2', '"version":1');
  expect(decodeBackup(legacy).ok).toBe(true);
  expect(decodeBackup(legacy + ' ')).toEqual({
    ok: false,
    reason: 'too-large',
  });
  const writer = new BackupOutput();
  writer.append(json);
  expect(writer.finish().size).toBe(maxBackupBytes);
  expect(() => writer.append(' ')).toThrow(
    expect.objectContaining({ reason: 'too-large' }),
  );
}, 20_000);

it('applies the same depth and structure limits before accepting JSON', () => {
  const nested = '['.repeat(maxBackupDepth) + '0' + ']'.repeat(maxBackupDepth);
  expect(decodeBackup(nested)).toEqual({ ok: false, reason: 'invalid-data' });
  expect(decodeBackup('[' + nested + ']')).toEqual({
    ok: false,
    reason: 'resource-limit',
  });
  const fragments = new BackupOutput();
  fragments.append('['.repeat(maxBackupDepth));
  expect(() => fragments.append('[')).toThrow(
    expect.objectContaining({ reason: 'resource-limit' }),
  );
  const exact = '[' + '0,'.repeat(maxBackupStructure - 1) + '0]';
  expect(decodeBackup(exact)).toEqual({ ok: false, reason: 'invalid-data' });
  expect(decodeBackup(exact.slice(0, -1) + ',0]')).toEqual({
    ok: false,
    reason: 'resource-limit',
  });
  const tokens = new BackupOutput();
  tokens.append(exact);
  expect(() => tokens.append('{}')).toThrow(
    expect.objectContaining({ reason: 'resource-limit' }),
  );
});

it('accepts the maximum number of flat tasks in the fixture and refuses one more', () => {
  const envelope = JSON.stringify(empty);
  const tokens = envelope.match(/[[{,:]/g)?.length ?? 0;
  const limit = Math.floor((maxBackupStructure - tokens + 1) / 21);
  const rows = Array.from({ length: limit + 1 }, (_, index) =>
    JSON.stringify({ ...task, id: String(index), title: 'Read' }),
  );
  const withTasks = (records: string) =>
    envelope.replace('"tasks":[]', '"tasks":[' + records + ']');
  const atLimit = withTasks(rows.slice(0, limit).join(','));
  expect(decodeBackup(atLimit).ok).toBe(true);
  const overLimit = withTasks(rows.join(','));
  expect(overLimit.length).toBeLessThan(maxBackupBytes);
  expect(decodeBackup(overLimit)).toEqual({
    ok: false,
    reason: 'resource-limit',
  });
  expect(() => new BackupOutput().append(overLimit)).toThrow(
    expect.objectContaining({ reason: 'resource-limit' }),
  );
}, 20_000);

it('reads v1 with explicit unknown deletion evidence and rejects malformed v2 before restore', async () => {
  const { deletedLocalDate, ...legacyHabit } = habit;
  expect(deletedLocalDate).toBe('unknown');
  const v1 = { ...populated, version: 1, habits: [legacyHabit] };
  expect(decodeBackup(JSON.stringify(v1))).toEqual({
    ok: true,
    backup: populated,
  });
  expect(decodeBackup(JSON.stringify({ ...v1, version: 9 }))).toEqual({
    ok: false,
    reason: 'unsupported-version',
  });
  expect(decodeBackup('{')).toEqual({ ok: false, reason: 'invalid-json' });
  await expect(
    decodeBackupFile(new Blob([new Uint8Array([0xc3, 0x28])])),
  ).rejects.toThrow();
  expect(
    decodeBackup(JSON.stringify({ ...populated, tasks: [{ id: 'task' }] })),
  ).toEqual({ ok: false, reason: 'invalid-data' });
  expect(decodeBackup(JSON.stringify({ ...populated, habits: [] }))).toEqual({
    ok: false,
    reason: 'invalid-references',
  });
  const target = new WorkspaceDatabase('h2b-invalid-target');
  const reader = new WorkspaceRepository(target);
  try {
    await reader.replaceWorkspace(populated);
    await expect(
      reader.replaceWorkspace({ ...populated, habits: [] }),
    ).rejects.toThrow('Invalid backup');
    expect(await reader.snapshot(at)).toEqual(populated);
  } finally {
    target.close();
  }
});

it('refuses legacy settings when exporting them would substitute different values', async () => {
  expect(() =>
    encodeBackup({
      ...populated,
      settings: {
        ...populated.settings,
        workspace: { ...populated.settings.workspace!, ambientVolume: -0 },
      },
    }),
  ).toThrow(expect.objectContaining({ reason: 'validation' }));
  const db = new WorkspaceDatabase('h2b-legacy-settings');
  try {
    const row = { ...defaultFocusSettings, shortBreakDurationMinutes: 61 };
    await (await db.open()).put('settings', row);
    await expect(
      new WorkspaceRepository(db).exportBackup(at),
    ).rejects.toMatchObject({ reason: 'validation' });
    expect(await (await db.open()).get('settings', 'settings')).toEqual(row);
  } finally {
    db.close();
  }
});
