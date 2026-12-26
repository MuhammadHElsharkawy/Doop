// @vitest-environment node
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  ManualOrderPrototype,
  orderKey,
} from '../../../../e2e/manual-ordering/prototype';
import { toIsoInstant } from '../clock/local-date';
import {
  StaleWorkspaceError,
  workspaceVersion,
} from '../database/workspace-database';
import type { Task, WorkspaceMetadata } from '../domain/workspace-records';
import { decodeBackup } from './backup';
import { WorkspaceRepository } from './workspace.repository';

const now = toIsoInstant(new Date('2026-01-01T12:00:00Z'));
const row = (id: string, status: Task['status'] = 'pending'): Task => ({
  id,
  title: id,
  priority: 'medium',
  dueDate: null,
  expectedSessions: null,
  status,
  createdAt: now,
  updatedAt: now,
  deletedAt: null,
  completedAt: status === 'completed' ? now : null,
});
let name: string;
let order: ManualOrderPrototype;
let peer: ManualOrderPrototype;
let repo: WorkspaceRepository;

beforeEach(async () => {
  name = 'doop-h3k-prototype-' + crypto.randomUUID();
  order = new ManualOrderPrototype(name);
  peer = new ManualOrderPrototype(name);
  repo = new WorkspaceRepository(order.database);
  for (const task of [
    row('a'),
    row('b'),
    row('c'),
    row('d', 'completed'),
    row('e', 'completed'),
  ])
    await repo.tasks.add(task, 0);
});

afterEach(() => {
  order.database.close();
  peer.database.close();
  vi.restoreAllMocks();
});

it('writes independent group ordering, preserves task rows and reloads from v5', async () => {
  const base = await order.load();
  expect(base).toEqual({
    generation: 0,
    revision: null,
    live: { pending: ['a', 'b', 'c'], completed: ['d', 'e'] },
  });
  const tasks = await repo.tasks.list();
  const first = await order.move(base, 'pending', 'c', -1);
  const second = await order.move(first, 'completed', 'd', 1);
  order.database.close();
  expect(await peer.load()).toEqual(second);
  expect(second).toMatchObject({
    revision: 2,
    live: { pending: ['a', 'c', 'b'], completed: ['e', 'd'] },
  });
  expect(await repo.tasks.list()).toEqual(tasks);
  expect((await order.database.open()).version).toBe(workspaceVersion);
});

it('commits only one same-revision concurrent move and rejects invalid destinations', async () => {
  const base = await order.load();
  const result = await Promise.allSettled([
    order.move(base, 'pending', 'b', -1),
    peer.move(base, 'pending', 'c', -1),
  ]);
  expect(result.filter(({ status }) => status === 'fulfilled')).toHaveLength(1);
  expect(result.filter(({ status }) => status === 'rejected')).toMatchObject([
    { reason: { name: 'ConstraintError' } },
  ]);
  const current = await order.load();
  await expect(order.move(current, 'pending', 'd', 1)).rejects.toHaveProperty(
    'name',
    'ConstraintError',
  );
  await expect(
    order.move(current, 'pending', current.live.pending[0], -1),
  ).rejects.toHaveProperty('name', 'ConstraintError');
  expect(await peer.load()).toEqual(current);
});

it('appends created and transitioned rows, and restores deleted tasks to their preserved slot', async () => {
  await order.move(await order.load(), 'pending', 'c', -1);
  await order.transition(0, 'new', () => row('new'));
  await order.transition(0, 'b', () => row('b', 'completed'));
  await order.transition(0, 'b', () => row('b'));
  await order.transition(0, 'c', () => ({ ...row('c'), deletedAt: now }));
  const deleted = await order.load();
  expect(deleted.live).toEqual({
    pending: ['a', 'new', 'b'],
    completed: ['d', 'e'],
  });
  await expect(order.move(deleted, 'pending', 'c', 1)).rejects.toHaveProperty(
    'name',
    'ConstraintError',
  );
  await order.transition(0, 'c', () => row('c'));
  expect((await peer.load()).live.pending).toEqual(['a', 'c', 'new', 'b']);
  const beforeEdit = await order.load();
  await order.transition(0, 'c', () => ({
    ...row('c'),
    title: 'renamed',
    priority: 'high',
  }));
  expect(await peer.load()).toEqual(beforeEdit);
});

it('aborts the Task transition if its order revision cannot be written', async () => {
  const saved = await order.move(await order.load(), 'pending', 'c', -1);
  const put = IDBObjectStore.prototype.put;
  const fault = vi
    .spyOn(IDBObjectStore.prototype, 'put')
    .mockImplementation(function (this: IDBObjectStore, value, key) {
      if (this.name === 'metadata' && value?.id === orderKey)
        throw new DOMException('Injected pressure', 'QuotaExceededError');
      return put.call(this, value, key);
    });
  try {
    await expect(
      order.transition(0, 'a', () => row('a', 'completed')),
    ).rejects.toHaveProperty('name', 'QuotaExceededError');
  } finally {
    fault.mockRestore();
  }
  expect(await repo.tasks.get('a')).toEqual(row('a'));
  expect(await peer.load()).toEqual(saved);
});

it('rejects untracked membership drift and malformed order without silently healing the sidecar', async () => {
  await order.move(await order.load(), 'pending', 'c', -1);
  await repo.tasks.add(row('later'), 0);
  await expect(peer.load()).rejects.toHaveProperty('name', 'ConstraintError');
  const db = await order.database.open();
  await db.put('metadata', {
    id: orderKey,
    kind: 'task-order',
    version: 1,
    generation: 0,
    revision: 1,
    pending: ['a', 'a', 'b', 'c', 'later'],
    completed: ['d', 'e'],
  } as unknown as WorkspaceMetadata);
  await expect(peer.load()).rejects.toThrow('duplicate');
});

it('proves the backup gate and rejects old generations after existing Clear on a disposable DB', async () => {
  const view = await order.move(await order.load(), 'pending', 'c', -1);
  const backup = await repo.exportBackup(now);
  const json = await backup.text();
  const result = decodeBackup(json);
  expect(result.ok).toBe(true);
  expect(json).not.toContain(orderKey);
  if (!result.ok) throw new Error('Fixture backup failed to decode');
  const target = new ManualOrderPrototype(
    'doop-h3k-prototype-' + crypto.randomUUID(),
  );
  try {
    const restored = new WorkspaceRepository(target.database);
    await restored.replaceWorkspace(result.backup);
    expect(await restored.tasks.list()).toEqual(await repo.tasks.list());
    expect((await target.load()).live.pending).toEqual(['a', 'b', 'c']);
    expect((await target.load()).live.pending).not.toEqual(view.live.pending);
  } finally {
    target.database.close();
  }
  const forgedV2 = JSON.stringify({
    ...JSON.parse(json),
    taskOrder: view.live,
  });
  expect(decodeBackup(forgedV2)).toEqual({ ok: false, reason: 'invalid-data' });
  const future = JSON.stringify({
    ...JSON.parse(json),
    version: 3,
    taskOrder: view.live,
  });
  expect(decodeBackup(future)).toEqual({
    ok: false,
    reason: 'unsupported-version',
  });

  await repo.clearWorkspace({
    id: 'prototype-clear',
    generation: view.generation,
  });
  expect(await repo.tasks.list()).toEqual([]);
  await expect(peer.move(view, 'pending', 'b', -1)).rejects.toBeInstanceOf(
    StaleWorkspaceError,
  );
  await expect(order.load()).rejects.toThrow('invalid for this workspace');
  expect(() => new ManualOrderPrototype('doop-workspace')).toThrow(
    'disposable',
  );
});
