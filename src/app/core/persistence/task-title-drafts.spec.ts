// @vitest-environment node
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { backupFixture } from '../../../../e2e/protected-replace/fixtures';
import {
  StaleWorkspaceError,
  WorkspaceDatabase,
} from '../database/workspace-database';
import { decodeBackup, decodeBackupFile } from './backup';
import type { Task, WorkspaceMetadata } from '../domain/workspace-records';
import { newTaskDraftIdentity, TaskDraftRepository } from './task-title-drafts';
import { taskDraftRange } from './task-title-draft-key';
import { WorkspaceRepository } from './workspace.repository';

const fixture = backupFixture('title-draft');
const task = { ...fixture.tasks[0], deletedAt: null };
const input = { id: 'first-intent', text: 'Private local title' };
let database: WorkspaceDatabase;
let repo: WorkspaceRepository;
let drafts: TaskDraftRepository;

beforeEach(async () => {
  database = new WorkspaceDatabase('title-draft-spec-' + crypto.randomUUID());
  repo = new WorkspaceRepository(database);
  drafts = repo.taskDrafts(TaskDraftRepository);
  await repo.tasks.add(task);
});

afterEach(() => {
  database.close();
  vi.restoreAllMocks();
});

it('checkpoints without updating a task, and a recovery claim fences the old owner', async () => {
  const identity = newTaskDraftIdentity(task, 0);
  await drafts.checkpoint(identity, false, task.title, input);
  const [first] = (await drafts.list(task.id)).drafts;
  const claimed = await drafts.claim(first, task.title);
  expect(claimed.input).toEqual(input);
  await expect(
    drafts.checkpoint(identity, true, task.title, input),
  ).rejects.toHaveProperty('name', 'ConstraintError');
  await expect(drafts.discard(first, first.revision)).rejects.toHaveProperty(
    'name',
    'ConstraintError',
  );
  expect(await repo.tasks.get(task.id)).toEqual(task);
  await drafts.discard(claimed, claimed.revision);
  expect((await drafts.list(task.id)).drafts).toEqual([]);
});

it('settles one operation atomically and keeps a newer checkpoint with the committed base', async () => {
  const identity = newTaskDraftIdentity(task, 0);
  const newer = { id: 'second-intent', text: 'Newer draft' };
  await drafts.checkpoint(identity, false, task.title, newer, {
    id: input.id,
    value: input.text,
  });
  await repo.tasks.update(
    task.id,
    (row) => ({ ...row, title: input.text }),
    'edit',
    0,
    drafts.settle(identity, input),
  );
  expect((await drafts.list(task.id)).drafts[0]).toMatchObject({
    input: newer,
    baseline: input.text,
    receipt: { id: input.id, result: 'applied' },
  });
  expect(await drafts.outcome(identity, input)).toMatchObject({
    title: input.text,
  });
  await expect(
    repo.tasks.update(
      task.id,
      (row) => ({ ...row, title: 'Replay' }),
      'edit',
      0,
      drafts.settle(identity, input),
    ),
  ).rejects.toHaveProperty('name', 'ConstraintError');
  expect((await repo.tasks.get(task.id))?.title).toBe(input.text);
  await drafts.checkpoint(identity, true, input.text, newer, {
    id: newer.id,
    value: newer.text,
  });
  await repo.tasks.update(
    task.id,
    (row) => ({ ...row, title: newer.text }),
    'edit',
    0,
    drafts.settle(identity, newer),
  );
  await drafts.discard(identity, undefined, newer.id);
  expect((await drafts.list(task.id)).drafts).toEqual([]);
  expect(
    await (await database.open()).getAll('metadata', taskDraftRange()),
  ).toEqual([]);
});

it('rolls back a task update if draft settlement fails', async () => {
  const identity = newTaskDraftIdentity(task, 0);
  await drafts.checkpoint(identity, false, task.title, input, {
    id: input.id,
    value: input.text,
  });
  const settle = drafts.settle(identity, input);
  await expect(
    repo.tasks.update(
      task.id,
      (row) => ({ ...row, title: input.text }),
      'edit',
      0,
      async (...args) => {
        await settle(...args);
        throw new DOMException('Injected abort', 'QuotaExceededError');
      },
    ),
  ).rejects.toHaveProperty('name', 'QuotaExceededError');
  expect(await repo.tasks.get(task.id)).toEqual(task);
  expect(await drafts.outcome(identity, input)).toBe('prepared');
  expect((await drafts.list(task.id)).drafts[0]).toMatchObject({
    input,
    receipt: null,
  });
});

it('requires the reviewed title and rejects a deleted or recreated task', async () => {
  const identity = newTaskDraftIdentity(task, 0);
  await drafts.checkpoint(identity, false, task.title, input);
  const [first] = (await drafts.list(task.id)).drafts;
  await repo.tasks.update(
    task.id,
    (row) => ({ ...row, title: 'Peer title' }),
    'edit',
    0,
  );
  await expect(drafts.claim(first, task.title)).rejects.toHaveProperty(
    'name',
    'ConstraintError',
  );
  const claim = await drafts.claim(first, 'Peer title');
  expect(claim.baseline).toBe('Peer title');
  await repo.tasks.softDelete(task.id, fixture.exportedAt, 0);
  expect((await drafts.list(task.id)).drafts).toEqual([]);
  await expect(drafts.claim(claim, 'Peer title')).rejects.toHaveProperty(
    'name',
    'ConstraintError',
  );
  const connection = await database.open();
  await connection.put('tasks', {
    ...task,
    createdAt: '2026-12-11T21:00:00.000Z' as typeof task.createdAt,
  });
  expect((await drafts.list(task.id)).drafts).toEqual([]);
});

it('rejects unsupported and malformed drafts without excluding valid drafts', async () => {
  const valid = newTaskDraftIdentity(task, 0);
  await drafts.checkpoint(valid, false, task.title, input);
  const [source] = (await drafts.list(task.id)).drafts;
  const connection = await database.open();
  for (const fields of [{ version: 99 }, { input: 'invalid' }]) {
    const next = { ...source, ...newTaskDraftIdentity(task, 0), ...fields };
    await connection.put('metadata', next as unknown as WorkspaceMetadata);
  }
  expect(await drafts.list(task.id)).toEqual({
    drafts: [source],
    unavailable: true,
  });
});

it('purges title records and keeps clear receipts atomically, fencing delayed writes', async () => {
  const identity = newTaskDraftIdentity(task, 0);
  await drafts.checkpoint(identity, false, task.title, input);
  const clear = { id: 'reset', generation: 0 };
  const originalDelete = IDBObjectStore.prototype.delete;
  vi.spyOn(IDBObjectStore.prototype, 'delete').mockImplementation(function (
    this: IDBObjectStore,
    key,
  ) {
    if (this.name === 'metadata' && key instanceof IDBKeyRange)
      throw new DOMException('Injected failure', 'QuotaExceededError');
    return originalDelete.call(this, key);
  });
  await expect(repo.clearWorkspace(clear)).rejects.toHaveProperty(
    'name',
    'QuotaExceededError',
  );
  expect(await repo.tasks.get(task.id)).toEqual(task);
  expect((await drafts.list(task.id)).drafts).toHaveLength(1);
  expect(await repo.wasWorkspaceCleared(clear)).toBe(false);
  vi.restoreAllMocks();
  await repo.clearWorkspace(clear);
  await repo.clearWorkspace(clear);
  expect(await repo.wasWorkspaceCleared(clear)).toBe(true);
  expect(
    await (await database.open()).getAll('metadata', taskDraftRange()),
  ).toEqual([]);
  await expect(
    drafts.checkpoint(identity, true, task.title, input),
  ).rejects.toBeInstanceOf(StaleWorkspaceError);
});

it('excludes draft metadata from backup and rejects an old-generation record left by a historical reset', async () => {
  const identity = newTaskDraftIdentity(task, 0);
  await drafts.checkpoint(identity, false, task.title, input);
  const file = await repo.exportBackup(fixture.exportedAt);
  expect(await file.text()).not.toContain(input.text);
  const decoded = await decodeBackupFile(file);
  expect(decoded).toMatchObject({
    ok: true,
    backup: { version: 2, tasks: [task] },
  });
  if (!decoded.ok) throw new Error('Synthetic backup did not decode');
  expect(
    decodeBackup(JSON.stringify({ ...decoded.backup, version: 1 })),
  ).toMatchObject({ ok: true });
  const connection = await database.open();
  const workspace = await repo.readMetadata();
  await connection.put('metadata', {
    ...workspace,
    generation: 1,
    revision: workspace.revision + 1,
  });
  expect(await connection.get('metadata', identity.id)).toBeDefined();
  expect((await drafts.list(task.id)).drafts).toEqual([]);
  await expect(repo.replaceWorkspace(decoded.backup)).rejects.toBeInstanceOf(
    StaleWorkspaceError,
  );
  await repo.readMetadata();
  await repo.replaceWorkspace(decoded.backup);
  expect(await repo.tasks.get(task.id)).toEqual(task);
  expect(await connection.get('metadata', identity.id)).toBeUndefined();
});
const propertyCases: {
  field: 'dueDate' | 'priority' | 'expectedSessions';
  intended: Task['dueDate' | 'priority' | 'expectedSessions'];
  peer: Task['dueDate' | 'priority' | 'expectedSessions'];
}[] = [
  { field: 'dueDate', intended: null, peer: '2030-08-12' as Task['dueDate'] },
  { field: 'priority', intended: 'high', peer: 'low' },
  { field: 'expectedSessions', intended: null, peer: 8 },
];

it.each(propertyCases)(
  '$field draft survives abort, checks the reviewed value, and cannot recover after deletion or reset',
  async ({ field, intended, peer }) => {
    const before = {
      ...task,
      dueDate: '2030-03-14' as Task['dueDate'],
      priority: 'medium' as const,
      expectedSessions: 2,
    };
    await repo.tasks.update(task.id, () => before, 'edit', 0);
    const identity = newTaskDraftIdentity(before, 0, field);
    const intent = { id: 'property-intent', text: String(intended ?? '') };
    await drafts.checkpoint(identity, false, before[field], intent, {
      id: intent.id,
      value: intended,
    });
    const settle = drafts.settle(identity, intent);
    await expect(
      repo.tasks.update(
        task.id,
        (row) => ({ ...row, [field]: intended }),
        'edit',
        0,
        async (...args) => {
          await settle(...args);
          throw new DOMException('Synthetic failure', 'QuotaExceededError');
        },
      ),
    ).rejects.toHaveProperty('name', 'QuotaExceededError');
    expect(await repo.tasks.get(task.id)).toEqual(before);
    expect(await drafts.outcome(identity, intent)).toBe('prepared');
    const [original] = (await drafts.list(task.id)).drafts;
    await repo.tasks.update(
      task.id,
      (row) => ({ ...row, [field]: peer, title: 'A concurrent title' }),
      'edit',
      0,
    );
    await expect(drafts.claim(original, before[field])).rejects.toHaveProperty(
      'name',
      'ConstraintError',
    );
    const candidate = await drafts.claim(original, peer);
    expect(candidate).toMatchObject({ baseline: peer, field, input: intent });
    await expect(
      drafts.discard(original, original.revision),
    ).rejects.toHaveProperty('name', 'ConstraintError');
    await drafts.checkpoint(candidate, true, peer, intent, {
      id: intent.id,
      value: intended,
    });
    await repo.tasks.update(
      task.id,
      (row) => ({ ...row, [field]: intended }),
      'edit',
      0,
      drafts.settle(candidate, intent),
    );
    expect(await repo.tasks.get(task.id)).toMatchObject({
      [field]: intended,
      title: 'A concurrent title',
    });
    await drafts.discard(candidate, undefined, intent.id);
    expect((await drafts.list(task.id)).drafts).toEqual([]);
    await drafts.checkpoint(identity, false, intended, intent);
    await repo.tasks.softDelete(task.id, fixture.exportedAt, 0);
    expect((await drafts.list(task.id)).drafts).toEqual([]);
    await expect(drafts.claim(original, intended)).rejects.toHaveProperty(
      'name',
      'ConstraintError',
    );
    await repo.clearWorkspace({ id: 'reset-property', generation: 0 });
    await expect(
      drafts.checkpoint(identity, true, intended, intent),
    ).rejects.toBeInstanceOf(StaleWorkspaceError);
    expect(
      await (await database.open()).getAll('metadata', taskDraftRange()),
    ).toEqual([]);
  },
);

it('keeps all four draft families out of backups while retaining the exact legacy title shape', async () => {
  const title = newTaskDraftIdentity(task, 0);
  await drafts.checkpoint(title, false, task.title, input, {
    id: input.id,
    value: input.text,
  });
  for (const [field, text] of [
    ['dueDate', '2031-04-09'],
    ['priority', 'high'],
    ['expectedSessions', '765'],
  ] as const) {
    await drafts.checkpoint(
      newTaskDraftIdentity(task, 0, field),
      false,
      task[field],
      { id: field, text },
    );
  }
  const db = await database.open();
  const raw = await db.get('metadata', title.id);
  expect(raw).toMatchObject({
    kind: 'title-draft',
    version: 1,
    prepared: { id: input.id, title: input.text },
  });
  expect(raw).not.toHaveProperty('field');
  expect(
    (await drafts.list(task.id)).drafts.map((draft) => draft.field).sort(),
  ).toEqual(['dueDate', 'expectedSessions', 'priority', 'title']);
  const file = await repo.exportBackup(fixture.exportedAt);
  const rawBackup = await file.text();
  for (const privateValue of [input.text, '2031-04-09', 'draft:task:'])
    expect(rawBackup).not.toContain(privateValue);
  expect(await decodeBackupFile(file)).toMatchObject({
    ok: true,
    backup: { tasks: [task] },
  });
  await repo.clearWorkspace({ id: 'reset-family', generation: 0 });
  expect(await db.getAll('metadata', taskDraftRange())).toEqual([]);
});
