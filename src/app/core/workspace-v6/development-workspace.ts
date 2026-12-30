import { unwrap, wrap, type IDBPDatabase, type IDBPTransaction } from 'idb';
import {
  toIsoInstant,
  toLocalDate,
  type LocalDate,
  type IsoInstant,
} from '../clock/local-date';
import { cueSound, type Mixed } from './mixed-contract';
import {
  goalOn,
  validGoalMinutes,
  type DurationGoal,
  type GoalPreference,
} from '../domain/duration-goals';
import { createRecordId } from '../domain/record-id';
import { sameTaskValue } from '../domain/task-fields';
import type {
  ActiveSession,
  FocusSession,
  PomodoroCycle,
  WorkspaceMetadata,
  WorkspaceRecords,
} from '../domain/workspace-records';
import {
  defaultPreferences,
  type Preferences,
} from '../preferences/preferences.service';
import {
  InvalidRecordError,
  isTaskView,
  recordValidators,
  recoverLegacySettings,
  restoreMissingMetadataRevision,
  upgradeLegacyHabit,
} from '../persistence/record-validation';
import type { BackupV2 } from '../persistence/backup';
import { taskDraftPrefix } from '../persistence/task-title-draft-key';
import {
  collections,
  control,
  local,
  modelFromCandidate,
  protocol,
  schema,
  storeNames,
  type Head,
} from './candidate-layout';
import {
  baseCollections,
  encodeRecoveryPortable,
  extensionCollections,
  portableFromLegacy,
} from './codec';
import { readTasks, taskWrites } from './task-packing';
import { recordBytes } from './legacy-reader';
import { serializeBackupValue } from '../persistence/backup';

import {
  appendSpans,
  breakActive,
  focusKey,
  focusedMs,
  validRuntime,
  type Runtime,
} from './focus-contract';

import {
  recordTaskTransition,
  updateTaskMembership,
  type TaskEvent,
  type TaskOrder,
} from './task-activity';

import { habitStorage } from './habit-storage';
import type { Habit } from '../domain/workspace-records';

export const activeKey = 'application:focus-checkpoint:1';
const cycleRevisionKey = 'application:cycle-revision:1';

export const rowLimit = 8192;
const legacyStores = [
  ...Object.keys(baseCollections),
  'settings',
  'metadata',
  'cycle',
  'activeSession',
];
const extensions = Object.keys(extensionCollections);
const invalid = (message: string) => new InvalidRecordError(message);
export type DevelopmentTransaction = IDBPTransaction<
  unknown,
  string[],
  'readwrite' | 'versionchange'
>;
type Task = WorkspaceRecords['tasks'];

function localMetadataKey(key: string) {
  return key.startsWith(taskDraftPrefix) || key.startsWith('receipt:clear:');
}

function readMetadata(head: Head): WorkspaceMetadata {
  return {
    id: 'workspace',
    generation: head.generation - 1,
    revision: head.revision,
    preferences: head.data.settings.preferences,
  };
}

export function checkHead(head: Head | undefined): Head {
  if (
    !head ||
    head.protocol !== protocol ||
    !Number.isSafeInteger(head.revision) ||
    !Number.isSafeInteger(head.generation) ||
    head.generation < 1 ||
    head.revision < head.generation ||
    !head.incarnation ||
    !head.data?.workspace ||
    !head.data.settings
  )
    throw invalid('Workspace v6 marker could not be verified');
  return head;
}

export async function verifyDevelopment(db: IDBPDatabase) {
  const native = unwrap(db);
  if (
    db.version !== schema.version ||
    JSON.stringify([...native.objectStoreNames].sort()) !==
      JSON.stringify(schema.stores.map((row) => row.name))
  )
    throw invalid('Workspace v6 layout could not be verified');
  const tx = db.transaction(storeNames);
  try {
    for (const spec of schema.stores) {
      const store = tx.objectStore(spec.name);
      if (
        store.keyPath !== spec.keyPath ||
        store.autoIncrement !== spec.autoIncrement ||
        JSON.stringify([...store.indexNames].sort()) !==
          JSON.stringify(spec.indexes.map((rule) => rule.name).sort()) ||
        spec.indexes.some((rule) => {
          const index = store.index(rule.name);
          return (
            JSON.stringify(index.keyPath) !== JSON.stringify(rule.keyPath) ||
            index.unique !== rule.unique ||
            index.multiEntry !== rule.multiEntry
          );
        })
      )
        throw invalid('Workspace v6 indexes could not be verified');
    }
    const controls = tx.objectStore(control);
    checkHead(await controls.get('head'));
    if ((await controls.count()) !== 1)
      throw invalid('Workspace v6 marker is ambiguous');
  } finally {
    await tx.done;
  }
}

export async function readLegacyForCopy(name: string, destination: string) {
  // Reopen a completed copy directly. Never create a store for these read-only probes.
  function openExisting(databaseName: string) {
    return new Promise<IDBDatabase | undefined>((resolve, reject) => {
      const request = indexedDB.open(databaseName);
      request.onupgradeneeded = () => request.transaction!.abort();
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => {
        if (request.error?.name === 'AbortError') resolve(undefined);
        else reject(request.error);
      };
    });
  }
  const existing = await openExisting(destination);
  if (existing) {
    existing.close();
    return undefined;
  }
  const source = await openExisting(name);
  if (!source) throw invalid('No legacy workspace is available to copy');
  const legacy = wrap(source);
  try {
    if (legacy.version < 1 || legacy.version > 5)
      throw invalid('Unsupported legacy database version');
    const sourceStores = legacyStores.filter(
      (store) => store !== 'metadata' || legacy.version >= 4,
    );
    const read = legacy.transaction(sourceStores, 'readonly');
    try {
      return {
        version: legacy.version,
        rows: await Promise.all(
          legacyStores.map((store) =>
            sourceStores.includes(store)
              ? read.objectStore(store).getAll(undefined, rowLimit + 1)
              : [],
          ),
        ),
      };
    } finally {
      await read.done;
    }
  } finally {
    legacy.close();
  }
}

export async function initializeDevelopment(
  db: IDBPDatabase,
  tx: DevelopmentTransaction,
  preferences: Preferences | null,
  legacy?: Awaited<ReturnType<typeof readLegacyForCopy>>,
) {
  const rows = legacy?.rows ?? [
    [],
    [],
    [],
    [],
    [],
    [],
    [{ id: 'workspace', generation: 0, revision: 0, preferences }],
    [],
    [],
  ];
  if (rows.some((store) => store.length > rowLimit))
    throw invalid('Workspace exceeds the qualified migration row limit');
  const [
    tasks,
    habits,
    schedules,
    completions,
    sessions,
    settings,
    metadata,
    cycles,
    active,
  ] = rows;
  const storedAuthority = metadata.find((row) => row.id === 'workspace');
  const authority =
    legacy && legacy.version < 4
      ? { id: 'workspace', generation: 0, revision: 0, preferences }
      : legacy?.version === 4
        ? (restoreMissingMetadataRevision(storedAuthority) ?? storedAuthority)
        : storedAuthority;
  if (
    !recordValidators.metadata(authority) ||
    settings.length > 1 ||
    cycles.length > 1 ||
    active.length > 1 ||
    !cycles.every(recordValidators.cycle) ||
    !active.every(recordValidators.activeSession) ||
    metadata.some(
      (row) =>
        typeof row.id !== 'string' ||
        (row.id !== 'workspace' && !localMetadataKey(row.id)),
    )
  )
    throw invalid('Workspace contains unsupported legacy evidence');
  if (active[0] && sessions.some((row) => row.id === active[0].sessionId))
    throw invalid('Active Focus session is already recorded in history');

  const exportedAt = toIsoInstant(new Date());
  const base = {
    format: 'doop-backup',
    version: 2,
    exportedAt,
    tasks,
    habits:
      legacy && legacy.version < 3 ? habits.map(upgradeLegacyHabit) : habits,
    schedules,
    completions,
    sessions,
    settings: {
      preferences: authority.preferences ?? defaultPreferences,
      workspace:
        settings[0] === undefined ? null : recoverLegacySettings(settings[0]),
    },
  } as BackupV2;
  const generation = authority.generation + 1;
  const revision = Math.max(generation, authority.revision);
  if (!Number.isSafeInteger(revision))
    throw invalid('Workspace generation exhausted');
  const workspace = {
    lineageId: createRecordId(),
    snapshotId: createRecordId(),
    sourceRevision: revision,
  };
  try {
    portableFromLegacy(base, workspace);
  } catch (cause) {
    throw new InvalidRecordError(
      'Legacy copy contains invalid productivity records',
      { cause },
    );
  }
  const oldCycle = cycles[0] as PomodoroCycle | undefined;
  const focusCycle = oldCycle
    ? {
        completedFocusSessions: oldCycle.completedFocusSessions,
        pendingBreak: oldCycle.pendingBreak,
      }
    : null;
  const head: Head = {
    protocol,
    incarnation: createRecordId(),
    generation,
    revision,
    data: {
      workspace,
      exportedAt,
      settings: base.settings,
      focusCycle,
      habitOrder: null,
      focusCueSettings: null,
    },
  };

  // Populate only a newly created v6 database. The legacy source is read-only.
  for (const spec of schema.stores) {
    const store = db.createObjectStore(spec.name);
    for (const rule of spec.indexes)
      store.createIndex(rule.name, rule.keyPath, {
        unique: rule.unique,
        multiEntry: rule.multiEntry,
      });
  }
  for (const name of Object.keys(
    baseCollections,
  ) as (keyof typeof baseCollections)[]) {
    const store = tx.objectStore(name);
    if (name === 'tasks') {
      for (const [key, value] of taskWrites(base.tasks))
        await store.add(value, key);
    } else for (const value of base[name]) await store.add({ value }, value.id);
  }
  const device = tx.objectStore(local);
  for (const value of metadata)
    if (value.id !== 'workspace') await device.add(value, value.id);
  if (active[0]) await device.add(active[0], activeKey);
  if (oldCycle?.revision) await device.add(oldCycle.revision, cycleRevisionKey);
  await tx.objectStore(control).add(head, 'head');
}

export async function exportDevelopment(
  db: IDBPDatabase,
  exportedAt: BackupV2['exportedAt'],
) {
  const { model } = await readDevelopmentSnapshot(db);
  return encodeRecoveryPortable({
    ...model,
    base: { ...model.base, exportedAt },
  });
}

export async function readDevelopmentSnapshot(db: IDBPDatabase) {
  const tx = db.transaction(storeNames);
  try {
    const [head, ...rows] = await Promise.all([
      tx.objectStore(control).get('head'),
      ...collections.map(({ name }) =>
        tx.objectStore(name).getAll(undefined, rowLimit + 1),
      ),
    ]);
    if (rows.some((group) => group.length > rowLimit))
      throw invalid('Workspace exceeds the qualified snapshot row limit');
    const sources = new Map(
      collections.map(({ name }, index) => [name, rows[index]]),
    );
    const authority = checkHead(head);
    const model = modelFromCandidate(authority, (name) =>
      name === 'tasks'
        ? readTasks(sources.get(name)!)
        : sources.get(name)!.map(({ value }) => value),
    );
    return { model, head: authority };
  } finally {
    await tx.done;
  }
}

export function developmentScopes(names: readonly string[], writable: boolean) {
  const physical = names.map((name) =>
    legacyStores.includes(name) && !Object.hasOwn(baseCollections, name)
      ? local
      : name,
  );
  return writable
    ? storeNames
    : [
        ...new Set([
          control,
          ...physical,
          ...(names.includes('settings') ? ['durationGoals'] : []),
          ...(names.includes('sessions')
            ? ['focusEvidence', 'focusTombstones']
            : []),
          ...(names.includes('tasks')
            ? ['taskDetails', 'taskOrders', 'taskCompletionEvents']
            : []),
          ...(names.includes('habits')
            ? [
                'habitRules',
                'habitIcons',
                'habitDayTotals',
                'habitHistoryEpochs',
              ]
            : []),
        ]),
      ];
}

export async function developmentView(
  tx: DevelopmentTransaction,
  owner: string,
) {
  let head = checkHead(await tx.objectStore(control).get('head'));
  let changed = false;
  const device = tx.objectStoreNames.contains(local)
    ? tx.objectStore(local)
    : undefined;

  const runtime = async (): Promise<Runtime | undefined> => {
    const value: unknown = await device?.get(focusKey);
    if (value === undefined) return;
    if (!validRuntime(value, head))
      throw invalid('Invalid Focus recovery checkpoint');
    return value;
  };
  const elapsed = (active: ActiveSession) =>
    active.accumulatedActiveMs +
    (active.status === 'running' ? (active.timing?.elapsedAtAnchorMs ?? 0) : 0);
  function verifiedSpans(previous: Runtime | undefined, target: number) {
    const active = previous?.active;
    if (!previous || !active) return [];
    const difference = target - focusedMs(previous.segments);
    if (!difference) return previous.segments;
    if (difference < 0 || active.status !== 'running' || !active.resumedAt)
      throw invalid('Focus evidence changed before commit');
    const start =
      Date.parse(active.resumedAt) + (active.timing?.elapsedAtAnchorMs ?? 0);
    return appendSpans(
      previous.segments,
      start,
      start + difference,
      active.timing,
    );
  }
  async function commitFocusReceipt(session: FocusSession) {
    if (!device) return;
    const previous = await runtime();
    const active =
      previous?.active ??
      ((await device.get(activeKey)) as ActiveSession | undefined);
    if (active?.sessionId !== session.id) return;
    if (previous?.active) {
      const milliseconds = Math.round(session.actualDurationSeconds * 1000);
      const segments = verifiedSpans(previous, milliseconds);
      if (
        milliseconds > 0 &&
        segments.length &&
        Math.abs(milliseconds - session.actualDurationSeconds * 1000) < 0.00001
      ) {
        await tx.objectStore('focusEvidence').add(
          {
            value: {
              sessionId: session.id,
              revision: head.data.workspace.sourceRevision + 1,
              kind:
                session.status === 'partial'
                  ? 'verified/checkpoint'
                  : 'verified/live',
              segments,
            },
          },
          session.id,
        );
      }
    }
    await device.add(
      {
        intent: JSON.stringify({ type: 'focus-completion', session }),
        witness: {
          incarnation: head.incarnation,
          generation: head.generation,
          revision: head.revision + 1,
        },
      },
      'receipt:application-focus:' + session.id,
    );
  }

  const updateHead = (data: Head['data']) => {
    head = { ...head, data };
    changed = true;
  };
  const boxed = (name: string) => {
    const store = tx.objectStore(name);
    const taskIndex = name === 'tasks' ? store.index('taskIds') : undefined;
    const withDetails = async (task: Task) => {
      const details = (await tx.objectStore('taskDetails').get(task.id))?.value;
      if (!details) return { ...task, description: null, tags: [] };
      const value = {
        ...task,
        description: details.description,
        tags: details.tags,
      };
      if (!isTaskView(value)) throw invalid('Invalid Task Details');
      return value;
    };
    const get = async (key: string) => {
      if (!taskIndex) return (await store.get(key))?.value;
      const found = await taskIndex.get(key);
      const task = found && readTasks([found]).find((task) => task.id === key);
      return task && withDetails(task);
    };

    const put = async (value: { id: string }, add = false) => {
      if (name === 'habits' && (head.data.habitOrder || add)) {
        const habit = value as Habit;
        const order = head.data.habitOrder;
        const ids = order
          ? [...order.ids]
          : (await store.getAll())
              .map((entry) => entry.value as Habit)
              .filter((entry) => !entry.deletedAt)
              .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
              .map((entry) => entry.id);
        const originalLength = ids.length;
        const index = ids.indexOf(habit.id);
        const key = 'habit-order-slot:' + habit.id;
        if (index >= 0 && habit.deletedAt) {
          await device?.put(index, key);
          ids.splice(index, 1);
        } else if (index < 0 && !habit.deletedAt) {
          const previous = await device?.get(key);
          ids.splice(
            typeof previous === 'number'
              ? Math.min(previous, ids.length)
              : ids.length,
            0,
            habit.id,
          );
          await device?.delete(key);
        }
        if (ids.length !== originalLength)
          updateHead({
            ...head.data,
            habitOrder: {
              revision: head.data.workspace.sourceRevision + 1,
              ids,
            },
          });
      }
      if (name === 'sessions' && add)
        await commitFocusReceipt(value as FocusSession);
      if (!taskIndex)
        return add
          ? store.add({ value }, value.id)
          : store.put({ value }, value.id);

      const prior = (await get(value.id)) as Task | undefined;
      const { description, tags, ...base } = value as Task;
      const revision = head.data.workspace.sourceRevision + 1;
      if (description !== undefined || tags !== undefined) {
        const details = tx.objectStore('taskDetails');
        if (
          (description !== undefined &&
            !sameTaskValue(description, prior?.description)) ||
          (tags !== undefined && !sameTaskValue(tags, prior?.tags))
        )
          await details.put(
            {
              value: {
                taskId: value.id,
                revision,
                description:
                  description === undefined
                    ? (prior?.description ?? null)
                    : description,
                tags: tags ?? prior?.tags ?? [],
              },
            },
            value.id,
          );
      }
      await recordTaskTransition(tx, prior, value as Task);
      await updateTaskMembership(tx, prior, value as Task, revision);
      value = base;
      const existing = await taskIndex.getKey(value.id);
      if (add || existing === undefined)
        return add
          ? store.add({ value, ids: [value.id] }, value.id)
          : store.put({ value, ids: [value.id] }, value.id);
      const row = await store.get(existing);
      if ('values' in row) {
        const values = readTasks([row]).map((task) =>
          task.id === value.id ? value : task,
        );
        const packed = { ids: row.ids, values };
        if (new Blob([serializeBackupValue(packed)]).size > recordBytes)
          throw invalid('Task storage page exceeds the portable record limit');
        return store.put(packed, existing);
      }
      return store.put({ ...row, value }, existing);
    };
    return {
      get,
      getKey: async (key: string) =>
        (await get(key)) === undefined ? undefined : key,
      getAll: async () => {
        const rows = await store.getAll();
        if (name === 'sessions') {
          const deleted = new Set(
            await tx.objectStore('focusTombstones').getAllKeys(),
          );
          return rows
            .filter(({ value }) => !deleted.has(value.id))
            .map(({ value }) => value);
        }
        if (!taskIndex) return rows.map((row) => row.value);
        return Promise.all(readTasks(rows).map(withDetails));
      },
      async historyEvidence() {
        return (await tx.objectStore('focusEvidence').getAll()).map(
          ({ value }) => value as Mixed['extensions']['focusEvidence'][number],
        );
      },
      async completionReceipt(id: string) {
        const receipt = await device?.get('receipt:application-focus:' + id);
        if (
          receipt?.witness?.incarnation !== head.incarnation ||
          receipt?.witness?.generation !== head.generation
        )
          return undefined;
        const intent: unknown = JSON.parse(receipt.intent);
        if (
          intent &&
          typeof intent === 'object' &&
          'session' in intent &&
          recordValidators.sessions(intent.session) &&
          intent.session.id === id
        )
          return intent.session;
        return undefined;
      },
      async tombstone(id: string, change: IsoInstant | number | undefined) {
        const tombstones = tx.objectStore('focusTombstones');
        const current = (await tombstones.get(id))?.value as
          Mixed['extensions']['focusTombstones'][number] | undefined;
        if (typeof change === 'number') {
          if (current?.revision !== change) return false;
          await tombstones.delete(id);
          return true;
        }
        if (current || change === undefined) return !current;
        const revision = head.data.workspace.sourceRevision + 1;
        await tombstones.add(
          { value: { sessionId: id, deletedAt: change, revision } },
          id,
        );
        return revision;
      },
      habitPortable: () =>
        habitStorage(tx, head, (habitOrder) =>
          updateHead({ ...head.data, habitOrder }),
        ),
      async completionEvents() {
        return (await tx.objectStore('taskCompletionEvents').getAll()).map(
          ({ value }) => value as TaskEvent,
        );
      },
      async orders() {
        return (await tx.objectStore('taskOrders').getAll()).map(
          ({ value }) => value as TaskOrder,
        );
      },
      async move(
        group: Task['status'],
        expected: number | undefined,
        baseline: string[],
        id: string,
        delta: number,
      ) {
        const orderStore = tx.objectStore('taskOrders');
        const current = (await orderStore.get(group))?.value as
          TaskOrder | undefined;
        const tasks = readTasks(await store.getAll()).filter(
          (task) => !task.deletedAt && task.status === group,
        );
        const ids = current?.ids ?? baseline;
        const membership = new Set(tasks.map((task) => task.id));
        if (
          current?.revision !== expected ||
          ids.length !== membership.size ||
          new Set(ids).size !== membership.size ||
          !ids.every((key) => membership.has(key)) ||
          ids.some((key, index) => key !== baseline[index])
        )
          throw new DOMException('Manual order changed', 'ConstraintError');
        const from = ids.indexOf(id);
        const to = from + delta;
        if (
          from < 0 ||
          to < 0 ||
          to >= ids.length ||
          !Number.isInteger(delta) ||
          delta === 0
        )
          throw new DOMException('Invalid move', 'ConstraintError');
        const moved = [...ids];
        moved.splice(from, 1);
        moved.splice(to, 0, id);
        const row: TaskOrder = {
          group,
          revision: head.data.workspace.sourceRevision + 1,
          ids: moved,
        };
        await orderStore.put({ value: row }, group);
        return row;
      },
      put,
      add: (value: { id: string }) => put(value, true),
      delete: async (key: string) => {
        if (taskIndex) throw invalid('Use task soft deletion');
        if (name === 'sessions') throw invalid('Use session soft deletion');
        return store.delete(key);
      },
      clear: () => store.clear(),
      index(index: string) {
        if (name === 'completions' && index === 'byOccurrence')
          return {
            get: async (key: [string, string]) =>
              (await store.index('occurrence').get(key))?.value,
          };
        if (name === 'schedules' && index === 'byHabit')
          return {
            getAll: async (key: string) =>
              (await store.getAll())
                .map((row) => row.value)
                .filter((value) => value.habitId === key),
          };
        throw invalid('Unsupported workspace index');
      },
    };
  };

  return {
    objectStore(name: string) {
      if (Object.hasOwn(baseCollections, name)) return boxed(name);
      if (!device)
        throw invalid('Local state is outside the workspace transaction');
      if (name === 'metadata')
        return {
          get: async (key: string) =>
            key === 'workspace' ? readMetadata(head) : device.get(key),
          getAll: (key: IDBKeyRange) => device.getAll(key),
          delete: (key: string | IDBKeyRange) => device.delete(key),
          add(value: WorkspaceMetadata) {
            if (!localMetadataKey(value.id))
              throw invalid('Unexpected local metadata');
            return device.add(value, value.id);
          },
          async put(value: WorkspaceMetadata) {
            if (value.id !== 'workspace') {
              if (!localMetadataKey(value.id))
                throw invalid('Unexpected local metadata');
              return device.put(value, value.id);
            }
            if (
              !recordValidators.metadata(value) ||
              value.revision !== head.revision + 1 ||
              (value.generation !== head.generation - 1 &&
                value.generation !== head.generation)
            )
              throw invalid('Invalid v6 workspace revision');
            const reset = value.generation === head.generation;
            head = {
              ...head,
              revision: value.revision,
              generation: value.generation + 1,
            };
            if (reset) {
              for (const name of extensions) await tx.objectStore(name).clear();
              for (const key of await device.getAllKeys())
                if (
                  typeof key !== 'string' ||
                  !key.startsWith('receipt:clear:')
                )
                  await device.delete(key);
            }
            updateHead({
              ...head.data,
              exportedAt: toIsoInstant(new Date()),
              workspace: {
                ...head.data.workspace,
                sourceRevision: head.data.workspace.sourceRevision + 1,
                snapshotId: createRecordId(),
              },
              settings: {
                ...head.data.settings,
                preferences: value.preferences ?? defaultPreferences,
              },
              ...(reset ? { habitOrder: null, focusCueSettings: null } : {}),
            });
            return 'workspace';
          },
        };
      if (name === 'settings') {
        const goals = tx.objectStoreNames.contains('durationGoals')
          ? tx.objectStore('durationGoals')
          : undefined;
        const readGoals = async () =>
          ((await goals?.getAll()) ?? []).map(
            ({ value }) => value as DurationGoal,
          );
        const put = (value: WorkspaceRecords['settings'] | null) => {
          updateHead({
            ...head.data,
            settings: { ...head.data.settings, workspace: value },
          });
          return Promise.resolve('settings');
        };
        return {
          readGoals,
          async writeGoal(
            date: LocalDate,
            observed: DurationGoal | undefined,
            preference: GoalPreference,
          ) {
            if (
              !goals ||
              !validGoalMinutes(preference.targetMinutes) ||
              date !== toLocalDate(new Date())
            )
              throw invalid('Invalid duration goal or effective date');
            const history = await readGoals();
            const current = goalOn(history, date);
            if (
              current?.id !== observed?.id ||
              current?.revision !== observed?.revision
            )
              throw new DOMException('Focus goal changed', 'ConstraintError');
            if (
              current?.enabled === preference.enabled &&
              current.targetMinutes === preference.targetMinutes
            )
              return;
            const revision = head.data.workspace.sourceRevision + 1;
            if (current && current.from < date)
              await goals.put(
                { value: { ...current, until: date, revision } },
                current.id,
              );
            const next = {
              ...preference,
              id: current?.from === date ? current.id : createRecordId(),
              revision,
              from: date,
              until: current
                ? current.until
                : (history
                    .map((row) => row.from)
                    .filter((from) => from > date)
                    .sort()[0] ?? null),
            };
            await goals.put({ value: next }, next.id);
          },
          get: async () => head.data.settings.workspace ?? undefined,
          getCues: async () => head.data.focusCueSettings,
          async putCues(
            cues: Omit<
              NonNullable<Mixed['extensions']['focusCueSettings']>,
              'revision'
            >,
          ) {
            const validSound = (sound: string | null) =>
              sound === null || cueSound(sound);
            if (
              !Number.isInteger(cues.volume) ||
              cues.volume < 0 ||
              cues.volume > 100 ||
              !validSound(cues.focusSound) ||
              !validSound(cues.breakSound)
            )
              throw invalid('Invalid Focus cues');
            const focusCueSettings = {
              ...cues,
              revision: head.data.workspace.sourceRevision + 1,
            };
            updateHead({ ...head.data, focusCueSettings });
            return focusCueSettings;
          },
          put,
          add: put,
          clear: () => put(null),
        };
      }
      if (name === 'cycle')
        return {
          async get() {
            const cycle = head.data.focusCycle;
            if (!cycle) return;
            const revision = await device.get(cycleRevisionKey);
            return { id: 'cycle', ...cycle, ...(revision ? { revision } : {}) };
          },
          async put(value: PomodoroCycle) {
            updateHead({
              ...head.data,
              focusCycle: {
                completedFocusSessions: value.completedFocusSessions,
                pendingBreak: value.pendingBreak,
              },
            });
            if (value.revision)
              await device.put(value.revision, cycleRevisionKey);
            else await device.delete(cycleRevisionKey);
            return 'cycle';
          },
          async clear() {
            updateHead({ ...head.data, focusCycle: null });
            await device.delete(cycleRevisionKey);
          },
        };
      if (name === 'activeSession')
        return {
          async ownsTimer() {
            const value = await runtime();
            return !value?.active || value.owner === owner;
          },
          async getQueue() {
            return (await runtime())?.queued ?? null;
          },
          async putQueue(taskId: string | null) {
            const previous = await runtime();
            await device.put(
              previous
                ? { ...previous, queued: taskId }
                : ({
                    version: 1,
                    incarnation: head.incarnation,
                    generation: head.generation,
                    revision: createRecordId(),
                    owner,
                    active: null,
                    segments: [],
                    queued: taskId,
                    uncertain: false,
                  } satisfies Runtime),
              focusKey,
            );
          },
          async get() {
            return (await runtime())?.active ?? device.get(activeKey);
          },
          async put(value: ActiveSession) {
            const previous = await runtime();
            const historical = (await device.get(activeKey)) as
              ActiveSession | undefined;
            if (!value.timing || historical?.sessionId === value.sessionId)
              return device.put(value, activeKey);
            const continues = previous?.active?.sessionId === value.sessionId;
            const next: Runtime = {
              version: 1,
              incarnation: head.incarnation,
              generation: head.generation,
              owner:
                continues &&
                previous?.active?.timing?.revision === value.timing.revision
                  ? previous.owner
                  : owner,
              revision: value.timing.revision,
              active: value,
              segments:
                continues && !breakActive(value)
                  ? verifiedSpans(previous, elapsed(value))
                  : [],
              queued: previous?.queued ?? null,
              uncertain: false,
            };
            if (!validRuntime(next, head))
              throw invalid(
                'Focus transition did not preserve timing evidence',
              );
            await device.delete(activeKey);
            return device.put(next, focusKey);
          },
          async delete() {
            await device.delete(activeKey);
            const previous = await runtime();
            if (previous)
              await device.put(
                { ...previous, active: null, segments: [], uncertain: false },
                focusKey,
              );
          },
          async clear() {
            await device.delete(activeKey);
            await device.delete(focusKey);
          },
        };
      throw invalid('Unsupported workspace store');
    },
    async finish() {
      if (changed) await tx.objectStore(control).put(head, 'head');
    },
  };
}
