// @vitest-environment node
import 'fake-indexeddb/auto';
import { afterEach, expect, it } from 'vitest';
import {
  browserPicker,
  disposableName,
  ProtectedReplaceHarness,
  type FaultPoint,
} from '../../../../e2e/protected-replace/harness';
import {
  backupFixture,
  inputFile,
  mockFile,
} from '../../../../e2e/protected-replace/fixtures';
import { decodeBackupFile } from './backup';
import { WorkspaceDatabase } from '../database/workspace-database';

const connections: ProtectedReplaceHarness[] = [];

async function open(
  name = disposableName(),
  fault?: (point: FaultPoint) => void,
) {
  const workspace = await ProtectedReplaceHarness.open(name, fault);
  connections.push(workspace);
  return workspace;
}

afterEach(() => {
  for (const workspace of connections.splice(0)) workspace.close();
});

async function ready(
  workspace: ProtectedReplaceHarness,
  file = inputFile(),
  id?: string,
) {
  const plan = await workspace.prepare(file, id);
  await workspace.verifySafetyFile(plan, mockFile().picker);
  return plan;
}

it('rejects the production name and refuses an existing legacy fixture before opening it', async () => {
  await expect(open('doop-workspace')).rejects.toThrow(
    'unexpected-database-name',
  );
  const name = disposableName();
  const request = indexedDB.open(name, 4);
  await new Promise<void>((resolve, reject) => {
    request.onsuccess = () => {
      request.result.close();
      resolve();
    };
    request.onerror = () => reject(new Error('fixture-open-failed'));
  });
  await expect(open(name)).rejects.toThrow('unexpected-database-version');
  expect(
    (await indexedDB.databases()).find((item) => item.name === name)?.version,
  ).toBe(4);
  expect(
    (await indexedDB.databases()).some(
      (item) => item.name === 'doop-workspace',
    ),
  ).toBe(false);
});

it.each([1, 2] as const)(
  'safely replaces all eligible data from v%s',
  async (version) => {
    const workspace = await open();
    expect(
      await workspace.replace(
        await ready(workspace, inputFile(backupFixture('source'))),
      ),
    ).toBe('committed');
    const before = await workspace.view();
    await workspace.edit(before.stamp, 'cycle', {
      id: 'cycle',
      completedFocusSessions: 2,
      pendingBreak: null,
    });
    const plan = await workspace.prepare(inputFile(backupFixture(), version));
    const safety = mockFile();
    await workspace.verifySafetyFile(plan, safety.picker);
    expect(await decodeBackupFile(safety.read())).toEqual({
      ok: true,
      backup: backupFixture('source'),
    });
    expect(await workspace.replace(plan)).toBe('committed');
    const imported = backupFixture();
    expect(await workspace.view()).toEqual({
      stamp: { generation: 2, revision: 3 },
      workspace: {
        id: 'workspace',
        generation: 2,
        revision: 2,
        preferences: imported.settings.preferences,
      },
      tasks: imported.tasks,
      habits: imported.habits,
      schedules: imported.schedules,
      completions: imported.completions,
      sessions: imported.sessions,
      settings: imported.settings.workspace,
      active: undefined,
      cycle: undefined,
    });
  },
);

it('rejects invalid, future, too large, overly deep and invalid-reference inputs before mutation', async () => {
  const workspace = await open();
  const before = await workspace.view();
  const fixture = backupFixture();
  for (const [blob, reason] of [
    [new Blob(['{']), 'invalid-json'],
    [
      new Blob([JSON.stringify({ ...fixture, version: 41 })]),
      'unsupported-version',
    ],
    [new Blob([new Uint8Array(64 * 1024 * 1024 + 1)]), 'too-large'],
    [new Blob(['['.repeat(17) + '0' + ']'.repeat(17)]), 'resource-limit'],
    [
      new Blob([JSON.stringify({ ...fixture, habits: [] })]),
      'invalid-references',
    ],
  ] as const) {
    await expect(workspace.prepare(blob)).rejects.toThrow(reason);
  }
  expect(await workspace.view()).toEqual(before);
});

it.each([
  'cancel',
  'partial',
  'mismatch',
  'write-error',
  'close-error',
] as const)(
  'fails closed on safety-file %s and keeps preferences',
  async (mode) => {
    const workspace = await open();
    await workspace.setPreferences(
      (await workspace.view()).stamp,
      backupFixture().settings.preferences,
    );
    const before = await workspace.view();
    const plan = await workspace.prepare(inputFile());
    await expect(
      workspace.verifySafetyFile(plan, mockFile(mode).picker),
    ).rejects.toThrow();
    await expect(workspace.replace(plan)).rejects.toThrow(
      'safety-file-not-verified',
    );
    expect(await workspace.view()).toEqual(before);
  },
);

it('fails closed when the browser offers no observed picker and requires protection even for preferences only', async () => {
  const workspace = await open();
  const plan = await workspace.prepare(inputFile());
  expect((await workspace.view()).workspace.preferences).not.toBeNull();
  await expect(workspace.verifySafetyFile(plan, browserPicker)).rejects.toThrow(
    'save-picker-unavailable',
  );
  await expect(workspace.replace(plan)).rejects.toThrow(
    'safety-file-not-verified',
  );
});

it.each(['uncertain', 'completion-pending', 'owned'] as const)(
  'blocks unresolved %s Focus evidence, including after the safety file was saved',
  async (focus) => {
    const name = disposableName();
    const workspace = await open(name);
    const peer = await open(name);
    const plan = await ready(workspace);
    await peer.setFocus((await peer.view()).stamp, focus);
    await expect(workspace.prepare(inputFile())).rejects.toThrow(
      'focus-not-verified-idle',
    );
    await expect(workspace.replace(plan)).rejects.toThrow(
      'focus-not-verified-idle',
    );
  },
);

it.each([
  ['timer', 'running'],
  ['timer', 'paused'],
  ['short-break', 'running'],
  ['long-break', 'paused'],
] as const)(
  'blocks %s %s without clearing the session',
  async (type, status) => {
    const workspace = await open();
    const startedAt = backupFixture().exportedAt;
    const timer = {
      id: 'active' as const,
      sessionId: 'synthetic',
      type,
      status,
      startedAt,
      resumedAt: status === 'running' ? startedAt : null,
      taskId: null,
      taskTitleSnapshot: null,
      accumulatedActiveMs: 0,
      plannedDurationMs: 300_000,
    };
    const stamp = (await workspace.view()).stamp;
    await workspace.edit(stamp, 'activeSession', timer);
    await expect(workspace.edit(stamp, 'activeSession', timer)).rejects.toThrow(
      'stale-write',
    );
    await expect(
      workspace.edit((await workspace.view()).stamp, 'activeSession', timer),
    ).rejects.toThrow('focus-owner-conflict');
    await expect(workspace.prepare(inputFile())).rejects.toThrow(
      'focus-not-verified-idle',
    );
    expect((await workspace.view()).active).toEqual(timer);
  },
);

it('blocks a pending break with no active row', async () => {
  const workspace = await open();
  await workspace.edit((await workspace.view()).stamp, 'cycle', {
    id: 'cycle',
    completedFocusSessions: 4,
    pendingBreak: 'long',
  });
  await expect(workspace.prepare(inputFile())).rejects.toThrow(
    'focus-not-verified-idle',
  );
});

it('invalidates a written safety file after preference or task writes on a peer', async () => {
  const name = disposableName();
  const workspace = await open(name);
  const peer = await open(name);
  const plan = await ready(workspace);
  await peer.edit(
    (await peer.view()).stamp,
    'tasks',
    backupFixture('peer').tasks[0],
  );
  const updated = await workspace.view();
  await expect(workspace.replace(plan)).rejects.toThrow('stale-snapshot');
  expect(await workspace.view()).toEqual(updated);
  const secondPlan = await ready(workspace);
  await peer.setPreferences(
    updated.stamp,
    backupFixture().settings.preferences,
  );
  await expect(workspace.replace(secondPlan)).rejects.toThrow('stale-snapshot');
});

it('serializes competing restores and rejects a suspended tab draft even without notifications', async () => {
  const name = disposableName();
  const workspace = await open(name);
  const peer = await open(name);
  const stale = (await peer.view()).stamp;
  const one = await ready(workspace);
  const two = await ready(peer, inputFile(backupFixture('other')));
  const results = await Promise.allSettled([
    workspace.replace(one),
    peer.replace(two),
  ]);
  expect(
    results.filter(
      (value) => value.status === 'fulfilled' && value.value === 'committed',
    ),
  ).toHaveLength(1);
  expect(results.filter((value) => value.status === 'rejected')).toHaveLength(
    1,
  );
  peer.close();
  const reconnected = await open(name);
  await expect(
    reconnected.edit(stale, 'tasks', backupFixture('stale').tasks[0]),
  ).rejects.toThrow('stale-write');
  expect((await reconnected.view()).stamp.generation).toBe(1);
});

it.each(['AbortError', 'QuotaExceededError'] as const)(
  'rolls back every store and records a definite abort on %s after writes',
  async (name) => {
    const database = disposableName();
    const writer = await open(database);
    await writer.replace(
      await ready(writer, inputFile(backupFixture('original'))),
    );
    const before = await writer.view();
    const faulted = await open(database, (point) => {
      if (point === 'before-receipt')
        throw new DOMException('Injected fixture failure', name);
    });
    const plan = await ready(faulted);
    expect(await faulted.replace(plan)).toBe('aborted');
    expect(await writer.reconcile(plan.id)).toBe('aborted');
    expect(await writer.view()).toEqual(before);
  },
);

it('keeps a lost pre-commit claim blocked until checked, then permits the same verified operation to retry', async () => {
  const name = disposableName();
  let lost = true;
  const workspace = await open(name, (point) => {
    if (point === 'after-claim' && lost) throw new Error('lost response');
  });
  const plan = await ready(workspace);
  const peer = await open(name);
  const rival = await ready(peer, inputFile(backupFixture('rival')));
  expect(await workspace.replace(plan)).toBe('unknown');
  await expect(peer.replace(rival)).rejects.toThrow('restore-pending');
  await expect(
    peer.edit(
      (await peer.view()).stamp,
      'tasks',
      backupFixture('race').tasks[0],
    ),
  ).rejects.toThrow('restore-pending');
  expect(await peer.reconcile(plan.id)).toBe('aborted');
  lost = false;
  expect(await workspace.replace(plan)).toBe('committed');
  expect(await peer.reconcile(plan.id)).toBe('committed');
});

it.each(['after-commit', 'verify'] as const)(
  'reconciles committed data after %s loses the outcome and prevents duplicate or mismatched replay',
  async (fault) => {
    const name = disposableName();
    const workspace = await open(name, (point) => {
      if (point === fault) throw new Error('lost verification');
    });
    const plan = await ready(workspace);
    expect(await workspace.replace(plan)).toBe('unknown');
    workspace.close();
    const reopened = await open(name);
    await expect(reopened.prepare(inputFile())).rejects.toThrow(
      'restore-pending',
    );
    expect(await reopened.reconcile(plan.id)).toBe('committed');
    const before = await reopened.view();
    const retry = await reopened.prepare(inputFile(), plan.id);
    expect(await reopened.replace(retry)).toBe('committed');
    const mismatched = await reopened.prepare(
      inputFile(backupFixture('different')),
      plan.id,
    );
    await expect(reopened.replace(mismatched)).rejects.toThrow(
      'operation-id-reused',
    );
    expect(await reopened.view()).toEqual(before);
  },
);

it('makes simultaneous same-plan submissions idempotent', async () => {
  const workspace = await open();
  const plan = await ready(workspace);
  const results = await Promise.all([
    workspace.replace(plan),
    workspace.replace(plan),
  ]);
  expect(results).toContain('committed');
  expect(await workspace.reconcile(plan.id)).toBe('committed');
  expect((await workspace.view()).stamp.generation).toBe(1);
});

it('exposes the unfenced production writer before and after Replace in a disposable v5 database', async () => {
  const name = disposableName();
  const fenced = await open(name);
  // Replay the old task-only transaction. The current repository is fenced.
  const database = new WorkspaceDatabase(name);
  try {
    expect((await database.open()).version).toBe(5);
    const plan = await ready(fenced);
    const before = (await fenced.view()).stamp;
    const queued = backupFixture('legacy').tasks[0];
    const addWithoutFence = () =>
      database.run(['tasks'], 'readwrite', (tx) =>
        tx.objectStore('tasks').add(queued),
      );
    await addWithoutFence();
    const changed = await fenced.view();
    expect(changed.stamp).toEqual(before);
    expect(changed.tasks).toContainEqual(queued);
    // A legacy write is invisible to the prototype revision. This is a
    // deliberately demonstrated safety gap, not a supported mixed-client flow.
    expect(await fenced.replace(plan)).toBe('committed');
    expect((await fenced.view()).tasks).not.toContainEqual(queued);
    await addWithoutFence();
    expect((await fenced.view()).tasks).toContainEqual(queued);
    expect((await fenced.view()).stamp.generation).toBe(before.generation + 1);
  } finally {
    database.close();
  }
});

it('rejects verified snapshot evidence when a persisted session starts after preflight', async () => {
  const name = disposableName();
  const workspace = await open(name);
  const peer = await open(name);
  const plan = await ready(workspace);
  const startedAt = backupFixture().exportedAt;
  await peer.edit((await peer.view()).stamp, 'activeSession', {
    id: 'active',
    sessionId: 'late-focus',
    type: 'timer',
    status: 'running',
    startedAt,
    resumedAt: startedAt,
    taskId: null,
    taskTitleSnapshot: null,
    accumulatedActiveMs: 0,
    plannedDurationMs: 300_000,
  });
  await expect(workspace.replace(plan)).rejects.toThrow(
    'focus-not-verified-idle',
  );
  expect((await workspace.view()).active?.sessionId).toBe('late-focus');
});

it('requires renewed proof even when a changed Focus preflight returns to idle', async () => {
  const workspace = await open();
  const plan = await ready(workspace);
  await workspace.setFocus((await workspace.view()).stamp, 'owned');
  await workspace.setFocus((await workspace.view()).stamp, 'idle');
  await expect(workspace.replace(plan)).rejects.toThrow('stale-snapshot');
  expect(await workspace.replace(await ready(workspace))).toBe('committed');
});
