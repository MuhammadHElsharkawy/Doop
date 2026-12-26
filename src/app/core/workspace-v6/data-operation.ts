import { unwrap, wrap, type IDBPDatabase } from 'idb';
import { toIsoInstant, type LocalDate } from '../clock/local-date';
import { goalOn } from '../domain/duration-goals';
import { createRecordId } from '../domain/record-id';
import { taskDraftPrefix } from '../persistence/task-title-draft-key';
import { defaultPreferences } from '../preferences/preferences.contract';
import {
  collections,
  control,
  local,
  storeNames,
  type Head,
  type Witness,
} from './candidate-layout';
import { encodeRecoveryPortable, portableFromLegacy } from './codec';
import {
  activeKey,
  checkHead,
  readDevelopmentSnapshot,
  rowLimit,
} from './development-workspace';
import { focusKey, validRuntime } from './focus-contract';
import { assertMixed, type Mixed } from './mixed-contract';
import { taskWrites } from './task-packing';

export type DataOperation = 'clear' | 'factory' | 'replace' | 'merge';
export type DataIntent = { id: string; kind: DataOperation; source: Witness };
export type DataSnapshot = Awaited<ReturnType<typeof readDevelopmentSnapshot>>;
type Row = Record<string, unknown>;
type Receipt = DataIntent & { generation: number };
const receiptPrefix = 'receipt:data:';
const rowKey = (row: Row, key: string) => String(row[key]);
const entries = (model: Mixed, scope: 'base' | 'extensions', name: string) =>
  (model[scope] as unknown as Record<string, Row[]>)[name];
const sameWitness = (a: Witness, b: Witness) =>
  a.incarnation === b.incarnation &&
  a.generation === b.generation &&
  a.revision === b.revision;

export function isDataIntent(value: unknown): value is DataIntent {
  if (
    !value ||
    typeof value !== 'object' ||
    !('id' in value) ||
    !('kind' in value) ||
    !('source' in value)
  )
    return false;
  const source = value.source;
  return (
    typeof value.id === 'string' &&
    /^[a-f0-9-]{36}$/.test(value.id) &&
    (value.kind === 'clear' ||
      value.kind === 'factory' ||
      value.kind === 'replace' ||
      value.kind === 'merge') &&
    !!source &&
    typeof source === 'object' &&
    'incarnation' in source &&
    typeof source.incarnation === 'string' &&
    'generation' in source &&
    Number.isSafeInteger(source.generation) &&
    'revision' in source &&
    Number.isSafeInteger(source.revision)
  );
}

export function resetModel(
  snapshot: DataSnapshot,
  kind: 'clear' | 'factory',
  date: LocalDate,
): Mixed {
  const current = snapshot.model;
  const factory = kind === 'factory';
  const goal = factory
    ? undefined
    : goalOn(current.extensions.durationGoals, date);
  const revision = current.workspace.sourceRevision + 1;
  const model = portableFromLegacy(
    {
      ...current.base,
      exportedAt: toIsoInstant(new Date()),
      tasks: [],
      habits: [],
      schedules: [],
      completions: [],
      sessions: [],
      settings: factory
        ? { preferences: defaultPreferences, workspace: null }
        : current.base.settings,
    },
    factory
      ? {
          lineageId: createRecordId(),
          snapshotId: createRecordId(),
          sourceRevision: 0,
        }
      : {
          ...current.workspace,
          snapshotId: createRecordId(),
          sourceRevision: revision,
          clearedThrough: revision,
        },
  );
  if (!factory) {
    model.extensions.focusCueSettings = current.extensions.focusCueSettings;
    if (goal)
      model.extensions.durationGoals = [
        { ...goal, from: date, until: null, revision },
      ];
  }
  return model;
}

export function isVerifiedEmpty(snapshot: DataSnapshot) {
  const { model } = snapshot;
  // D4 initializes an enabled 120-minute goal. That generated default is not user data.
  const goals = model.extensions.durationGoals;
  return (
    snapshot.head.generation === 1 &&
    collections.every(
      ({ scope, name }) =>
        name === 'durationGoals' || entries(model, scope, name).length === 0,
    ) &&
    (goals.length === 0 ||
      (goals.length === 1 &&
        goals[0].enabled &&
        goals[0].targetMinutes === 120 &&
        goals[0].until === null)) &&
    model.workspace.clearedThrough === undefined &&
    !model.base.settings.workspace &&
    !model.extensions.focusCycle &&
    !model.extensions.focusCueSettings &&
    Object.entries(defaultPreferences).every(
      ([key, value]) =>
        model.base.settings.preferences[
          key as keyof typeof defaultPreferences
        ] === value,
    )
  );
}

export function admitModel(model: Mixed) {
  assertMixed(model);
  const packed = [...taskWrites(model.base.tasks)];
  if (
    packed.length > rowLimit ||
    collections.some(
      ({ scope, name }) =>
        name !== 'tasks' && entries(model, scope, name).length > rowLimit,
    )
  )
    throw new Error('restore-capacity');
  return packed;
}

export async function receiptFor(db: IDBPDatabase, intent: DataIntent) {
  if (!isDataIntent(intent)) throw new Error('invalid-operation');
  const receipt: Receipt | undefined = await db.get(
    local,
    receiptPrefix + intent.id,
  );
  if (!receipt) return false;
  if (
    receipt.kind !== intent.kind ||
    !sameWitness(receipt.source, intent.source) ||
    receipt.generation !== intent.source.generation + 1
  )
    throw new Error('operation-identity-conflict');
  return true;
}

export async function applyDataOperation(
  db: IDBPDatabase,
  intent: DataIntent,
  snapshot: DataSnapshot,
  model: Mixed,
  emptyException = false,
  verifySafety?: () => Promise<void>,
) {
  if (!sameWitness(intent.source, snapshot.head)) throw new Error('stale-plan');
  if (await receiptFor(db, intent)) return;
  const packed = admitModel(model);
  // Keep the resulting workspace within the same validated export envelope.
  await encodeRecoveryPortable(model);
  if (
    intent.kind === 'merge' ||
    (intent.kind === 'replace' && !emptyException)
  ) {
    if (!verifySafety) throw new Error('safety-unavailable');
    await verifySafety();
  }
  const tx = db.transaction(storeNames, 'readwrite');
  void tx.done.catch(() => undefined);
  try {
    const head = checkHead(await tx.objectStore(control).get('head'));
    if (!sameWitness(head, intent.source)) throw new Error('stale-plan');
    const device = tx.objectStore(local);
    const runtime: unknown = await device.get(focusKey);
    if (runtime !== undefined && !validRuntime(runtime, head))
      throw new Error('focus-blocked');
    if (
      (runtime &&
        validRuntime(runtime, head) &&
        (runtime.active || runtime.uncertain || runtime.queued)) ||
      (await device.get(activeKey)) ||
      head.data.focusCycle?.pendingBreak
    )
      throw new Error('focus-blocked');
    if (
      emptyException &&
      (intent.kind !== 'replace' || !isVerifiedEmpty(snapshot))
    )
      throw new Error('safety-unavailable');
    const deviceKeys = await device.getAllKeys();
    if (
      deviceKeys.some(
        (key) => typeof key === 'string' && key.startsWith(taskDraftPrefix),
      )
    )
      throw new Error('drafts-blocked');
    for (const { name, scope, key } of collections) {
      const rows = entries(model, scope, name);
      const old = entries(snapshot.model, scope, name);
      const values = new Map(
        rows.map((row) => [rowKey(row, key), JSON.stringify(row)]),
      );
      const previous = new Map(
        old.map((row) => [rowKey(row, key), JSON.stringify(row)]),
      );
      const changed = (id: string) => previous.get(id) !== values.get(id);
      if (
        intent.kind === 'merge' &&
        ![...previous.keys(), ...values.keys()].some(changed)
      )
        continue;
      const store = tx.objectStore(name);
      if (name === 'tasks' || intent.kind !== 'merge') await store.clear();
      if (name === 'tasks') {
        const native = unwrap(store);
        for (const [key, row] of packed) await wrap(native.add(row, key));
      } else {
        if (intent.kind === 'merge') {
          for (const id of previous.keys())
            if (changed(id)) await store.delete(id);
        }
        for (const value of rows) {
          const id = rowKey(value, key);
          if (intent.kind !== 'merge' || changed(id))
            await store.put({ value }, id);
        }
      }
    }
    for (const key of deviceKeys) {
      if (
        typeof key === 'string' &&
        (key.startsWith(receiptPrefix) || key.startsWith('receipt:clear:'))
      )
        continue;
      await device.delete(key);
    }
    const { base, extensions } = model;
    const workspace = { ...model.workspace };
    if (
      intent.kind === 'replace' &&
      workspace.lineageId === head.data.workspace.lineageId
    ) {
      workspace.sourceRevision =
        Math.max(workspace.sourceRevision, head.data.workspace.sourceRevision) +
        1;
      if (head.data.workspace.clearedThrough !== undefined)
        workspace.clearedThrough = Math.max(
          workspace.clearedThrough ?? 0,
          head.data.workspace.clearedThrough,
        );
    }
    const next: Head = {
      ...head,
      generation: head.generation + 1,
      revision: head.revision + 1,
      data: {
        workspace,
        exportedAt: base.exportedAt,
        settings: base.settings,
        habitOrder: extensions.habitOrder,
        focusCycle: extensions.focusCycle,
        focusCueSettings: extensions.focusCueSettings,
      },
    };
    await device.add(
      { ...intent, generation: next.generation } satisfies Receipt,
      receiptPrefix + intent.id,
    );
    await tx.objectStore(control).put(next, 'head');
    await tx.done;
  } catch (error) {
    try {
      tx.abort();
    } catch {
      /* already settled */
    }
    await tx.done.catch(() => undefined);
    if (!(await receiptFor(db, intent))) throw error;
  }
}
