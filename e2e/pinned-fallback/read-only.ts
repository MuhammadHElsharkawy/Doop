import { serializeBackupValue } from '../../src/app/core/persistence/backup';
import { focusKey, validRuntime } from '../compatible-service/focus-contract';
import {
  version,
  protocol,
  schema,
  collections,
  control,
  local,
  storeNames,
  modelFromCandidate,
  type Head,
  type Witness,
} from '../portable-v3/candidate-layout';
import { readTasks } from '../portable-v3/task-packing';
import { encodeRecoveryPortable } from '../portable-v3/codec';
import {
  recoveryBytes,
  recoveryBudget,
} from '../read-only-recovery/legacy-reader';

export type Failure =
  | 'missing'
  | 'blocked'
  | 'storage'
  | 'version'
  | 'layout'
  | 'marker'
  | 'data'
  | 'local'
  | 'changed'
  | 'bounds';
export class RecoveryFailure extends Error {
  constructor(readonly code: Failure) {
    super(code);
  }
}
const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const counter = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
function fields(
  value: unknown,
  keys: string[],
): value is Record<string, unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    Object.keys(value).length === keys.length &&
    keys.every((key) => Object.hasOwn(value, key))
  );
}
function validWitness(value: {
  incarnation: unknown;
  generation: unknown;
  revision: unknown;
}): value is Witness {
  return (
    typeof value.incarnation === 'string' &&
    uuid.test(value.incarnation) &&
    counter(value.generation) &&
    counter(value.revision) &&
    value.revision >= value.generation
  );
}

function parseHead(value: unknown): Head {
  if (
    !fields(value, [
      'protocol',
      'incarnation',
      'generation',
      'revision',
      'data',
    ]) ||
    value['protocol'] !== protocol ||
    !fields(value['data'], [
      'workspace',
      'exportedAt',
      'settings',
      'habitOrder',
      'focusCycle',
      'focusCueSettings',
    ])
  )
    throw new RecoveryFailure('marker');
  const { incarnation, generation, revision } = value;
  if (!validWitness({ incarnation, generation, revision }))
    throw new RecoveryFailure('marker');
  // Snapshot payload fields are checked together by modelFromCandidate.
  return value as unknown as Head;
}

function localRecord(key: IDBValidKey, value: unknown, head: Head): void {
  if (key === 'draft' && typeof value === 'string') return;
  if (key === focusKey && validRuntime(value, head)) return;
  if (
    typeof key === 'string' &&
    key.startsWith('receipt:') &&
    key.length > 8 &&
    fields(value, ['intent', 'witness']) &&
    typeof value['intent'] === 'string' &&
    fields(value['witness'], ['incarnation', 'generation', 'revision'])
  ) {
    const { incarnation, generation, revision } = value['witness'];
    if (
      validWitness({ incarnation, generation, revision }) &&
      incarnation === head.incarnation &&
      generation === head.generation &&
      typeof revision === 'number' &&
      revision <= head.revision
    )
      return;
  }
  // The pinned contract cannot interpret unclassified pending runtime state.
  throw new RecoveryFailure('local');
}

export function sameWitness(a: Witness, b: Witness): boolean {
  return (
    a.incarnation === b.incarnation &&
    a.generation === b.generation &&
    a.revision === b.revision
  );
}

function request<T>(source: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    source.onsuccess = () => resolve(source.result);
    source.onerror = () => reject(source.error);
  });
}

function openExisting(name: string, signal: AbortSignal): Promise<IDBDatabase> {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const opening = indexedDB.open(name);
    let finished = false;
    const timer = setTimeout(() => fail(new RecoveryFailure('blocked')), 5000);
    const cancel = () => fail(signal.reason);
    const finish = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', cancel);
      finished = true;
    };
    function fail(error: unknown) {
      if (finished) return;
      finish();
      reject(error);
    }
    signal.addEventListener('abort', cancel, { once: true });
    opening.onupgradeneeded = () => {
      // A versionless open can propose creation of a missing database.
      opening.transaction?.abort();
      fail(new RecoveryFailure('missing'));
    };
    opening.onblocked = () => fail(new RecoveryFailure('blocked'));
    opening.onerror = () => fail(new RecoveryFailure('storage'));
    opening.onsuccess = () => {
      if (finished) {
        opening.result.close();
        return;
      }
      finish();
      resolve(opening.result);
    };
  });
}

async function withConnection<T>(
  name: string,
  signal: AbortSignal,
  work: (db: IDBDatabase, checkConnection: () => void) => Promise<T>,
) {
  // Qualification build accepts only isolated loopback origins and fixture names.
  if (
    location.hostname !== '127.0.0.1' ||
    (name !== 'doop-workspace' &&
      (!name.startsWith('doop-h8a-') || !uuid.test(name.slice(9))))
  )
    throw new RecoveryFailure('storage');
  const db = await openExisting(name, signal);
  let invalidated = false;
  db.onversionchange = db.onclose = () => {
    invalidated = true;
    db.close();
  };
  const check = () => {
    signal.throwIfAborted();
    if (invalidated) throw new RecoveryFailure('changed');
  };
  try {
    check();
    if (db.version !== version) throw new RecoveryFailure('version');
    return await work(db, check);
  } finally {
    db.close();
  }
}

function exactLayout(db: IDBDatabase, tx: IDBTransaction) {
  const stores = [...db.objectStoreNames].sort().map((name) => {
    const store = tx.objectStore(name);
    return {
      name,
      keyPath: store.keyPath,
      autoIncrement: store.autoIncrement,
      indexes: [...store.indexNames].sort().map((name) => {
        const index = store.index(name);
        return {
          name,
          keyPath: index.keyPath,
          unique: index.unique,
          multiEntry: index.multiEntry,
        };
      }),
    };
  });
  if (JSON.stringify(stores) !== JSON.stringify(schema.stores))
    throw new RecoveryFailure('layout');
}

async function transaction<T>(
  db: IDBDatabase,
  names: string[],
  work: (tx: IDBTransaction) => Promise<T>,
): Promise<T> {
  const tx = db.transaction(names, 'readonly');
  const done = new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error ?? new RecoveryFailure('storage'));
  });
  void done.catch(() => undefined);
  try {
    const result = await work(tx);
    await done;
    return result;
  } catch (error) {
    try {
      tx.abort();
    } catch {
      /* Already completed or aborted. */
    }
    await done.catch(() => undefined);
    throw error;
  }
}

async function scan(
  store: IDBObjectStore,
  consume: (key: IDBValidKey, value: unknown) => void,
) {
  let range: IDBKeyRange | undefined;
  for (;;) {
    const [keys, values] = await Promise.all([
      request(store.getAllKeys(range, 16)),
      request(store.getAll(range, 16)),
    ]);
    for (const [index, key] of keys.entries()) consume(key, values[index]);
    if (keys.length < 16) return;
    range = IDBKeyRange.lowerBound(keys[keys.length - 1], true);
  }
}

async function readSnapshot(db: IDBDatabase, check: () => void) {
  if (
    JSON.stringify([...db.objectStoreNames].sort()) !==
    JSON.stringify(schema.stores.map((row) => row.name))
  )
    throw new RecoveryFailure('layout');
  return transaction(db, storeNames, async (tx) => {
    exactLayout(db, tx);
    const controls = tx.objectStore(control);
    const head = parseHead(await request(controls.get('head')));
    if ((await request(controls.count())) !== 1)
      throw new RecoveryFailure('marker');

    const data = new Map<string, unknown[]>();
    let bytes = 0;
    let frames = 0;
    const budget = (value: unknown) => {
      check();
      if (++frames > 200_000) throw new RecoveryFailure('bounds');
      try {
        bytes += new Blob([serializeBackupValue(value as object)]).size;
      } catch {
        throw new RecoveryFailure('data');
      }
      if (bytes > recoveryBytes) throw new RecoveryFailure('bounds');
    };
    budget(head);
    await scan(tx.objectStore(local), (key, value) => {
      budget(value);
      localRecord(key, value, head);
    });
    for (const collection of collections) {
      const rows: unknown[] = [];
      data.set(collection.name, rows);
      await scan(tx.objectStore(collection.name), (key, row) => {
        budget(row);
        if (collection.name === 'tasks') {
          if (typeof key === 'string') {
            if (
              !fields(row, ['ids', 'value']) ||
              !fieldsForKey(row['value'], 'id', key)
            )
              throw new RecoveryFailure('data');
          } else if (
            !fields(row, ['ids', 'values']) ||
            !Array.isArray(key) ||
            key.length !== 1 ||
            typeof key[0] !== 'number' ||
            !Number.isSafeInteger(key[0]) ||
            key[0] < 0
          ) {
            throw new RecoveryFailure('data');
          }
          try {
            rows.push(...readTasks([row] as Parameters<typeof readTasks>[0]));
          } catch {
            throw new RecoveryFailure('data');
          }
        } else {
          if (
            !fields(row, ['value']) ||
            !fieldsForKey(row['value'], collection.key, key)
          )
            throw new RecoveryFailure('data');
          rows.push(row['value']);
        }
      });
    }
    try {
      return {
        head,
        model: modelFromCandidate(head, (name) => data.get(name) ?? []),
      };
    } catch {
      throw new RecoveryFailure('data');
    }
  });
}

function fieldsForKey(
  value: unknown,
  field: string,
  key: IDBValidKey,
): boolean {
  return (
    typeof key === 'string' &&
    typeof value === 'object' &&
    value !== null &&
    (value as Record<string, unknown>)[field] === key
  );
}

export async function inspect(name: string, signal: AbortSignal) {
  const snapshot = await withConnection(name, signal, (db, connection) => {
    const time = recoveryBudget(signal);
    return readSnapshot(db, () => {
      connection();
      time();
    });
  });
  const {
    head: { incarnation, generation, revision },
    model,
  } = snapshot;
  return {
    witness: { incarnation, generation, revision },
    preferences: model.base.settings.preferences,
    counts: [
      model.base.tasks.length,
      model.base.habits.length,
      model.base.sessions.length,
    ],
  };
}

export function portableExport(
  name: string,
  expected: Witness,
  signal: AbortSignal,
): Promise<Blob> {
  return withConnection(name, signal, async (db, connection) => {
    const time = recoveryBudget(signal);
    const source = await readSnapshot(db, () => {
      connection();
      time();
    });
    if (!sameWitness(expected, source.head))
      throw new RecoveryFailure('changed');
    const output = await encodeRecoveryPortable(source.model, signal);
    connection();
    const current = await transaction(db, [control], async (tx) =>
      parseHead(await request(tx.objectStore(control).get('head'))),
    );
    connection();
    if (!sameWitness(source.head, current))
      throw new RecoveryFailure('changed');
    return output;
  });
}
