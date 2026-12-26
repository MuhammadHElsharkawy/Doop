import { deleteDB, openDB, type DBSchema, type IDBPDatabase } from 'idb';
import { maxBackupBytes } from '../persistence/backup';
import {
  RecoveryError,
  recoveryBudget,
  recoveryBytes,
  isLegacyHeader,
  scanLegacy,
  type FramedRow,
  type LegacyHeader,
} from './legacy-reader';
import {
  recordValidators,
  upgradeLegacyHabit,
} from '../persistence/record-validation';

const marker = 'doop-h7c-readonly-v1';
const stageVersion = 1;

interface StoredRow {
  key: [string, string];
  raw: string;
  ordinal: number;
  schedule?: [string, string, string];
  until?: string | null;
  occurrence?: [string, string];
}

interface Head {
  id: 'verified';
  marker: typeof marker;
  header: LegacyHeader;
  rows: number;
  bytes: number;
}

interface Stage extends DBSchema {
  rows: {
    key: StoredRow['key'];
    value: StoredRow;
    indexes: {
      schedule: [string, string, string];
      occurrence: [string, string];
    };
  };
  head: { key: string; value: Head };
}

function requireIsolation(name: string) {
  if (globalThis.isSecureContext && /^doop-d5-stage-[0-9a-f-]{36}$/.test(name))
    return;
  const authorized =
    typeof document === 'undefined'
      ? location.origin === 'http://127.0.0.1:4399' &&
        location.pathname === '/h8b-recovery-worker.js'
      : document
          .querySelector('meta[name="doop-h7c"]')
          ?.getAttribute('content') === location.origin;
  if (
    !/^doop-h7c-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(
      name,
    ) ||
    !/^http:\/\/127\.0\.0\.1:\d+$/.test(location.origin) ||
    !authorized
  )
    throw new Error('Disposable origin and staging name required');
}

function stored(row: FramedRow, ordinal: number): StoredRow {
  const { collection, value, raw } = row;
  if (
    value.id.length > 4096 ||
    ('habitId' in value && value.habitId.length > 4096)
  )
    throw new RecoveryError('record-limit');
  const result: StoredRow = { key: [collection, value.id], raw, ordinal };
  if ('effectiveFrom' in value) {
    result.schedule = [value.habitId, value.effectiveFrom, value.id];
    result.until = value.effectiveTo;
  }
  if ('scheduledDate' in value)
    result.occurrence = [value.habitId, value.scheduledDate];
  return result;
}

async function verifySchedules(db: IDBPDatabase<Stage>, check: () => void) {
  const tx = db.transaction('rows');
  let previous: StoredRow | undefined;
  for await (const cursor of tx.store.index('schedule')) {
    check();
    const row = cursor.value;
    const [habit, from] = cursor.key;
    if (
      !(await tx.store.getKey(['habits', habit])) ||
      (previous?.schedule?.[0] === habit &&
        (!previous.until || previous.until > from))
    )
      throw new RecoveryError('references');
    previous = row;
  }
  await tx.done;
}

async function compare(
  db: IDBPDatabase<Stage>,
  file: Blob,
  head: Head,
  check: () => void,
) {
  let count = 0;
  if (file.size !== head.bytes) throw new RecoveryError('corrupt');
  const header = await scanLegacy(
    file,
    async (row) => {
      const expected = stored(row, count);
      const actual = await db.get('rows', expected.key);
      if (!actual || JSON.stringify(actual) !== JSON.stringify(expected))
        throw new RecoveryError('corrupt');
      count++;
    },
    check,
  );
  if (
    count !== head.rows ||
    (await db.count('rows')) !== count ||
    JSON.stringify(header) !== JSON.stringify(head.header)
  )
    throw new RecoveryError('corrupt');
  // A comparison input may repeat the same row while omitting a different row.
  // Readback must prove uniqueness independently, so verify monotonic coverage
  // against the stored input sequence on each pass.
}

export async function stageLegacy(
  file: Blob,
  name: string,
  options: {
    signal?: AbortSignal;
    beforeWrite?: (count: number) => Promise<void>;
  } = {},
) {
  requireIsolation(name);
  if (file.size > recoveryBytes) throw new RecoveryError('file-limit');
  const check = recoveryBudget(options.signal);
  let created = false;
  const db = await openDB<Stage>(name, stageVersion, {
    upgrade(candidate, oldVersion, _version, tx) {
      if (oldVersion !== 0) return tx.abort();
      created = true;
      const rows = candidate.createObjectStore('rows', { keyPath: 'key' });
      rows.createIndex('schedule', 'schedule');
      rows.createIndex('occurrence', 'occurrence', { unique: true });
      candidate.createObjectStore('head', { keyPath: 'id' });
    },
  });
  if (!created) {
    db.close();
    throw new RecoveryError('incomplete');
  }
  let verified = false;
  try {
    let rows = 0;
    const header = await scanLegacy(
      file,
      async (row) => {
        await options.beforeWrite?.(rows);
        check();
        try {
          await db.add('rows', stored(row, rows));
        } catch (error) {
          if (error instanceof DOMException && error.name === 'ConstraintError')
            throw new RecoveryError('corrupt');
          throw error;
        }
        rows++;
      },
      check,
    );
    await verifySchedules(db, check);
    const head = {
      id: 'verified',
      marker,
      header,
      rows,
      bytes: file.size,
    } as const;
    await compare(db, file, head, check);
    check();
    await db.add('head', head);
    verified = true;
    return head;
  } finally {
    db.close();
    if (!verified) await deleteDB(name);
  }
}

async function readonlyStage<T>(
  name: string,
  use: (db: IDBPDatabase<Stage>, head: Head) => Promise<T>,
) {
  requireIsolation(name);
  const db = await openDB<Stage>(name, undefined, {
    upgrade(_db, _old, _next, tx) {
      tx.abort();
    },
  });
  try {
    if (
      db.version !== stageVersion ||
      !db.objectStoreNames.contains('head') ||
      !db.objectStoreNames.contains('rows')
    )
      throw new RecoveryError('unsupported');
    const tx = db.transaction(['head', 'rows'], 'readonly');
    const keys = tx.objectStore('rows').indexNames;
    if (
      !keys.contains('schedule') ||
      !keys.contains('occurrence') ||
      !tx.objectStore('rows').index('occurrence').unique
    )
      throw new RecoveryError('unsupported');
    const head = await tx.objectStore('head').get('verified');
    const count = await tx.objectStore('rows').count();
    await tx.done;
    if (
      !head ||
      Object.keys(head).length !== 5 ||
      head.id !== 'verified' ||
      head.marker !== marker ||
      head.rows !== count ||
      !isLegacyHeader(head.header) ||
      !Number.isSafeInteger(head.bytes) ||
      head.bytes < 1 ||
      head.bytes > recoveryBytes
    )
      throw new RecoveryError('incomplete');
    return await use(db, head);
  } finally {
    db.close();
  }
}

export async function visitVerifiedLegacy(
  name: string,
  visit: (row: FramedRow) => void,
  signal?: AbortSignal,
): Promise<LegacyHeader> {
  const check = recoveryBudget(signal);
  return readonlyStage(name, async (db, head) => {
    const tx = db.transaction('rows');
    for await (const cursor of tx.store) {
      check();
      const stored = cursor.value;
      // The stored frame was parsed, validated and compared with the source
      // before the verified marker was committed.
      const collection = stored.key[0] as FramedRow['collection'];
      const raw: string = stored.raw;
      const parsed: unknown = JSON.parse(raw);
      const value =
        collection === 'habits' && head.header.version === 1
          ? upgradeLegacyHabit(parsed)
          : parsed;
      if (
        !Object.hasOwn(recordValidators, collection) ||
        !recordValidators[collection](value) ||
        value.id !== stored.key[1]
      )
        throw new RecoveryError('corrupt');
      visit({ collection, raw, value });
    }
    await tx.done;
    check();
    return head.header;
  });
}

export async function deleteLegacyStage(name: string): Promise<void> {
  requireIsolation(name);
  await deleteDB(name);
}

export const inspectStage = (name: string) =>
  readonlyStage(name, async (_db, head) => head);

export function verifiedCopy(name: string, file: Blob) {
  return readonlyStage(name, async (db, head) => {
    const check = recoveryBudget();
    await verifySchedules(db, check);
    await compare(db, file, head, check);
    return {
      file: file.slice(0, file.size, 'application/json'),
      exceedsNormalLimit: file.size > maxBackupBytes,
    };
  });
}
