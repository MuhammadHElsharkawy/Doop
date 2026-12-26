// @vitest-environment node
import 'fake-indexeddb/auto';
import { afterEach, expect, it, vi } from 'vitest';
import { backupFixture } from '../../../../e2e/protected-replace/fixtures';
import {
  StaleWorkspaceError,
  WorkspaceDatabase,
} from '../database/workspace-database';
import { WorkspaceRepository } from './workspace.repository';

const connections: WorkspaceDatabase[] = [];
const sample = backupFixture('fence');
const task = { ...sample.tasks[0], deletedAt: null };
const habit = {
  ...sample.habits[0],
  deletedAt: null,
  deletedLocalDate: null,
};
const schedule = sample.schedules[0];
const date = habit.startDate;
const at = sample.exportedAt;

function client(name = 'doop-write-fence-' + crypto.randomUUID()) {
  const database = new WorkspaceDatabase(name);
  connections.push(database);
  return { name, database, repo: new WorkspaceRepository(database) };
}

afterEach(() => {
  for (const database of connections.splice(0)) database.close();
  vi.restoreAllMocks();
});

type Write = (repo: WorkspaceRepository) => Promise<unknown>;

it.each<[string, Write]>([
  ['task add', (repo) => repo.tasks.add(task)],
  ['task save', (repo) => repo.tasks.save(task)],
  ['task edit', (repo) => repo.tasks.update(task.id, (row) => row, 'edit')],
  [
    'task complete',
    (repo) => repo.tasks.update(task.id, (row) => row, 'complete'),
  ],
  ['task reopen', (repo) => repo.tasks.update(task.id, (row) => row, 'reopen')],
  ['task undo', (repo) => repo.tasks.update(task.id, (row) => row, 'undo')],
  ['task delete', (repo) => repo.tasks.softDelete(task.id, at)],
  [
    'habit and schedule create',
    (repo) => repo.habits.createWithSchedule(habit, schedule),
  ],
  [
    'habit and schedule edit',
    (repo) =>
      repo.habits.editWithSchedule(
        habit,
        habit,
        schedule.weekdays,
        schedule.id,
        date,
        at,
      ),
  ],
  [
    'habit archive',
    (repo) => repo.habits.setArchived(habit.id, true, date, at),
  ],
  [
    'habit restore',
    (repo) => repo.habits.setArchived(habit.id, false, date, at),
  ],
  ['habit delete', (repo) => repo.habits.softDelete(habit.id, at, date)],
  ['schedule add', (repo) => repo.schedules.add(schedule)],
  ['schedule replace', (repo) => repo.schedules.replace(schedule)],
  [
    'log',
    (repo) =>
      repo.completions.setOccurrence(habit.id, date, {
        complete: true,
        id: 'occurrence',
        now: at,
      }),
  ],
  [
    'unlog',
    (repo) =>
      repo.completions.setOccurrence(habit.id, date, {
        complete: false,
        id: 'occurrence',
      }),
  ],
  ['session create', (repo) => repo.sessions.saveIfAbsent(sample.sessions[0])],
  ['session delete', (repo) => repo.sessions.delete(sample.sessions[0].id)],
  ['active row delete', (repo) => repo.activeSession.delete('active')],
  [
    'cycle save',
    (repo) =>
      repo.cycle.save({
        id: 'cycle',
        completedFocusSessions: 1,
        pendingBreak: null,
      }),
  ],
  [
    'settings change',
    (repo) => repo.updateFocusSettings(() => sample.settings.workspace!),
  ],
  [
    'preference change',
    (repo) => repo.writePreferences(() => sample.settings.preferences),
  ],
  [
    'preference initialization',
    (repo) => repo.initializePreferences(sample.settings.preferences),
  ],
  [
    'clear',
    (repo) => repo.clearWorkspace({ id: 'stale-clear', generation: 0 }),
  ],
])(
  'rejects a stale %s mutation atomically without a notification',
  async (_label, write) => {
    const { name, repo } = client();
    const peer = client(name).repo;
    await repo.readMetadata();
    await peer.replaceWorkspace(sample);
    const before = await peer.readMetadata();
    await expect(write(repo)).rejects.toBeInstanceOf(StaleWorkspaceError);
    expect(await peer.readMetadata()).toEqual(before);
    expect(await peer.snapshot(at)).toEqual(sample);
  },
);

it('serializes two compatible writers and increments revision without changing generation', async () => {
  const { name, repo, database } = client();
  const peer = client(name).repo;
  const start = await repo.readMetadata();
  await peer.readMetadata();
  await Promise.all([
    repo.tasks.add(task),
    peer.habits.createWithSchedule(habit, schedule),
  ]);
  expect(await repo.readMetadata()).toMatchObject({
    generation: start.generation,
    revision: start.revision + 2,
  });
  expect(await repo.tasks.get(task.id)).toEqual(task);
  expect(await repo.schedules.get(schedule.id)).toEqual(schedule);
  expect((await database.open()).version).toBe(5);
});

it('invalidates a resumed client, then permits fresh work without replaying a delayed draft', async () => {
  const { name, repo, database } = client();
  const peer = client(name).repo;
  const starting = await repo.readMetadata();
  const queued = () => repo.tasks.add(task, starting.generation);
  database.close();
  await peer.replaceWorkspace(sample);
  await expect(queued()).rejects.toBeInstanceOf(StaleWorkspaceError);
  await expect(repo.tasks.add(task)).rejects.toBeInstanceOf(
    StaleWorkspaceError,
  );
  const refreshed = await repo.readMetadata();
  await expect(queued()).rejects.toBeInstanceOf(StaleWorkspaceError);
  await repo.tasks.add({ ...task, id: 'fresh' }, refreshed.generation);
  expect(await repo.tasks.get('fresh')).toMatchObject({ id: 'fresh' });
  expect(await repo.tasks.get(task.id)).toEqual(sample.tasks[0]);
});

it('rejects a delayed Focus transition before its callback can run', async () => {
  const { name, repo } = client();
  const peer = client(name).repo;
  const expected = await repo.focusSnapshot();
  await peer.replaceWorkspace(sample);
  const transition = vi.fn();
  expect(
    await repo.updateFocus(expected, transition, 'recovery'),
  ).toMatchObject({ result: 'conflict' });
  expect(transition).not.toHaveBeenCalled();
  expect(await peer.snapshot(at)).toEqual(sample);
});

it('reconciles a lost Clear response and never clears later changes on duplicate retry', async () => {
  const { name, database, repo } = client();
  const metadata = await repo.replaceWorkspace(sample);
  const intent = { id: 'known-clear', generation: metadata.generation };
  const write = database.write.bind(database);
  vi.spyOn(database, 'write').mockImplementationOnce(async (...args) => {
    await write(...args);
    throw new Error('Lost commit acknowledgement');
  });
  await repo.clearWorkspace(intent);
  const fresh = client(name).repo;
  await fresh.tasks.add({ ...task, id: 'after-clear' });
  await Promise.all([
    fresh.clearWorkspace(intent),
    client(name).repo.clearWorkspace(intent),
  ]);
  expect((await fresh.readMetadata()).generation).toBe(metadata.generation + 1);
  expect(await fresh.tasks.get('after-clear')).toBeDefined();
  await expect(
    fresh.clearWorkspace({ ...intent, generation: metadata.generation + 1 }),
  ).rejects.toThrow('identity conflict');
});

it('rolls back records, settings, generation and receipt on quota abort, then retries once', async () => {
  const { database, repo } = client();
  const metadata = await repo.replaceWorkspace(sample);
  const intent = { id: 'aborted-clear', generation: metadata.generation };
  const write = database.write.bind(database);
  vi.spyOn(database, 'write').mockImplementationOnce(
    (names, operation, key, generation) =>
      write(
        names,
        async (tx) => {
          await operation(tx);
          throw new DOMException('Injected quota abort', 'QuotaExceededError');
        },
        key,
        generation,
      ),
  );
  await expect(repo.clearWorkspace(intent)).rejects.toMatchObject({
    name: 'QuotaExceededError',
  });
  expect(await repo.readMetadata()).toEqual(metadata);
  expect(await repo.snapshot(at)).toEqual(sample);
  expect(await repo.wasWorkspaceCleared(intent)).toBe(false);
  await repo.clearWorkspace(intent);
  expect(await repo.wasWorkspaceCleared(intent)).toBe(true);
  expect((await repo.readMetadata()).generation).toBe(metadata.generation + 1);
});
