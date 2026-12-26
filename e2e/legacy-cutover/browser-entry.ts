import { openDB, unwrap, type IDBPDatabase } from 'idb';
import {
  WorkspaceDatabase,
  type Store,
  type WorkspaceSchema,
  type WorkspaceWriteTransaction,
} from '../../src/app/core/database/workspace-database';
import { validScheduleHistory } from '../../src/app/core/domain/habit-history';
import { decodeBackupFile } from '../../src/app/core/persistence/backup';
import type {
  Habit,
  HabitSchedule,
} from '../../src/app/core/domain/workspace-records';
import {
  recordValidators,
  recoverLegacySettings,
} from '../../src/app/core/persistence/record-validation';
import {
  replacementStores,
  WorkspaceRepository,
} from '../../src/app/core/persistence/workspace.repository';
import { backupFixture } from '../protected-replace/fixtures';
import {
  createMarker,
  markerKey,
  nextVersion,
  read,
  readAuthority,
  verifyLayout,
  verifyV6,
  type CompatibilityMarker,
} from './v6-compatibility';

const name = 'doop-workspace';
export const fixtureRowLimit = 4096;
type Phase =
  | 'idle'
  | 'prepared'
  | 'opening'
  | 'blocked'
  | 'staged'
  | 'committed-unverified'
  | 'ready'
  | 'failed';
export type Fault =
  | 'none'
  | 'quota'
  | 'hold'
  | 'hold-after-commit'
  | 'omit-marker'
  | 'malformed'
  | 'wrong-protocol'
  | 'bad-anchor'
  | 'bad-index'
  | 'read-abort';

export function requireFixtureOrigin(path: string): void {
  if (
    !/^http:\/\/127\.0\.0\.1:\d+$/.test(location.origin) ||
    location.pathname !== path ||
    document
      .querySelector('meta[name="doop-h2c2d"]')
      ?.getAttribute('content') !== location.origin
  )
    throw new Error('Expected the disposable cutover origin');
}

export async function inspect(
  tx: IDBTransaction,
  verifiedV6 = false,
  extraMetadata?: (value: unknown) => boolean,
  rowLimit = fixtureRowLimit,
) {
  const rows = await Promise.all(
    replacementStores.map(async (store) => {
      const objectStore = tx.objectStore(store);
      const limit = rowLimit + Number(verifiedV6 && store === 'metadata');
      const records: unknown[] = await read(
        objectStore.getAll(undefined, limit + 1),
      );
      if (records.length > limit)
        throw new Error('Disposable fixture row limit exceeded');
      if (verifiedV6 && store === 'metadata')
        return [
          store,
          records.filter(
            (record) =>
              !(
                record &&
                typeof record === 'object' &&
                'id' in record &&
                record.id === markerKey
              ),
          ),
        ] as const;
      return [store, records] as const;
    }),
  );
  const image = new Map<Store, unknown[]>(rows);
  for (const [store, records] of rows) {
    if (
      !records.every((record) => {
        if (recordValidators[store](record)) return true;
        if (store === 'metadata' && extraMetadata?.(record)) return true;
        if (store === 'settings') {
          try {
            recoverLegacySettings(record);
            return true;
          } catch {
            return false;
          }
        }
        // v5 Clear receipts are part of the existing metadata store.
        return (
          store === 'metadata' &&
          !!record &&
          typeof record === 'object' &&
          'id' in record &&
          typeof record.id === 'string' &&
          record.id.startsWith('receipt:clear:') &&
          'kind' in record &&
          record.kind === 'clear-workspace' &&
          'generation' in record &&
          typeof record.generation === 'number' &&
          Number.isSafeInteger(record.generation) &&
          record.generation > 0
        );
      })
    )
      throw new Error('Invalid v5 ' + store);
  }
  if (!image.get('metadata')?.some(recordValidators.metadata))
    throw new Error('Missing v5 workspace metadata');
  if (
    !validScheduleHistory(
      image.get('habits') as Habit[],
      image.get('schedules') as HabitSchedule[],
    )
  )
    throw new Error('Invalid schedule history');
  const occurrence = tx.objectStore('completions').index('byOccurrence');
  const schedule = tx.objectStore('schedules').index('byHabit');
  return {
    rows,
    indexes: {
      occurrence: { keyPath: occurrence.keyPath, unique: occurrence.unique },
      schedules: { keyPath: schedule.keyPath, unique: schedule.unique },
    },
  };
}

function holdUpgrade(store: IDBObjectStore): void {
  // Only the crash test uses this hook. Keep a request queued until the
  // separately owned browser dies, so no successful transaction can race it.
  const keepAlive = () => {
    store.get(markerKey).onsuccess = keepAlive;
  };
  keepAlive();
}

class FixtureDatabase extends WorkspaceDatabase {
  constructor(
    private readonly connectionV6: IDBPDatabase<WorkspaceSchema>,
    private readonly admitted: CompatibilityMarker,
    generation: number,
  ) {
    super(name);
    this.observeGeneration(generation);
  }
  override open(): Promise<IDBPDatabase<WorkspaceSchema>> {
    return Promise.resolve(this.connectionV6);
  }
  override write<Result>(
    names: readonly Store[],
    operation: (tx: WorkspaceWriteTransaction) => Promise<Result>,
    operationKey?: string,
    expected?: number,
  ): Promise<Result> {
    return super.write(
      names,
      async (tx) => {
        const { marker } = await readAuthority(unwrap(tx));
        if (JSON.stringify(marker) !== JSON.stringify(this.admitted))
          throw new Error('Compatibility authority changed');
        return operation(tx);
      },
      operationKey,
      expected,
    );
  }
}

export function openExisting() {
  // Never request version 6 while diagnosing an interrupted open.
  return openDB<WorkspaceSchema>(name, undefined, {
    upgrade: (_candidate, _oldVersion, _newVersion, tx) => {
      void tx.done.catch(() => undefined);
      tx.abort();
    },
  });
}

export class CutoverProbe {
  phase: Phase = 'idle';
  error = '';
  upgrades = 0;
  discoveredVersion?: number;
  openedVersion?: number;
  readonly timing = { preflightMs: 0, exclusiveMs: 0, openMs: 0, proofMs: 0 };
  private connection?: IDBPDatabase<WorkspaceSchema>;
  private database?: FixtureDatabase;
  private repository?: WorkspaceRepository;

  constructor(
    private readonly assertFocusIdle?: (tx: IDBTransaction) => Promise<void>,
    private readonly extraMetadata?: (value: unknown) => boolean,
  ) {}

  private async existingVersion(): Promise<number> {
    const version = (await indexedDB.databases()).find(
      (item) => item.name === name,
    )?.version;
    if (version !== 5 && version !== nextVersion)
      throw new Error('Expected a seeded disposable workspace');
    return version;
  }

  async prepare() {
    const started = performance.now();
    if (
      this.phase === 'opening' ||
      this.phase === 'blocked' ||
      this.phase === 'staged' ||
      this.phase === 'committed-unverified'
    )
      throw new Error('Cutover attempt already pending');
    this.discoveredVersion = (await indexedDB.databases()).find(
      (item) => item.name === name,
    )?.version;
    // A catalog hint is not sufficient authorization to request an upgrade.
    // Inspect the actual version without requesting one, and abort creation.
    const db = await openExisting();
    this.openedVersion = db.version;
    if (db.version === nextVersion) {
      return this.adopt(db);
    }
    try {
      if (db.version !== 5) throw new Error('Expected durable v5 or v6');
      const tx = db.transaction(replacementStores);
      verifyLayout(unwrap(db), unwrap(tx));
      await this.assertFocusIdle?.(unwrap(tx));
      const data = await inspect(unwrap(tx), false, this.extraMetadata);
      await tx.done;
      this.timing.preflightMs = performance.now() - started;
      this.phase = 'prepared';
      return data;
    } catch (error) {
      this.phase = 'failed';
      this.error = String(error);
      throw error;
    } finally {
      db.close();
    }
  }

  async begin(fault: Fault = 'none'): Promise<void> {
    if (this.phase !== 'prepared')
      throw new Error('Verified v5 preflight required');
    this.phase = 'opening';
    this.error = '';
    const started = performance.now();
    let failure: unknown;
    try {
      const db = await openDB<WorkspaceSchema>(name, nextVersion, {
        blocked: () => {
          this.phase = 'blocked';
        },
        upgrade: (candidate, oldVersion, _newVersion, tx) => {
          this.upgrades++;
          void tx.done.catch(() => undefined);
          void (async () => {
            const exclusiveStarted = performance.now();
            if (oldVersion !== 5)
              throw new Error('Only an existing v5 fixture may cut over');
            // Revalidate under the upgrade transaction after all old handles
            // are gone. An old writer could change v5 after preflight.
            const nativeTx = unwrap(tx);
            verifyLayout(unwrap(candidate), nativeTx);
            const store = nativeTx.objectStore('metadata');
            const workspace: unknown = await read(store.get('workspace'));
            if (!recordValidators.metadata(workspace))
              throw new Error('Invalid workspace metadata');
            await inspect(nativeTx, false, this.extraMetadata);
            await this.assertFocusIdle?.(nativeTx);
            const marker = createMarker(workspace);
            const record =
              fault === 'malformed'
                ? { id: markerKey }
                : fault === 'wrong-protocol'
                  ? { ...marker, protocol: 'unknown' }
                  : fault === 'bad-anchor'
                    ? { ...marker, cutoverRevision: marker.cutoverRevision + 1 }
                    : marker;
            if (fault !== 'omit-marker') await read(store.add(record));
            this.timing.exclusiveMs = performance.now() - exclusiveStarted;
            if (fault === 'bad-index') {
              const completions = nativeTx.objectStore('completions');
              completions.deleteIndex('byOccurrence');
              completions.createIndex('byOccurrence', [
                'habitId',
                'scheduledDate',
              ]);
            }
            this.phase = 'staged';
            if (fault === 'quota')
              throw new DOMException(
                'Injected quota abort',
                'QuotaExceededError',
              );
            if (fault === 'hold') holdUpgrade(store);
          })().catch((error: unknown) => {
            failure = error;
            try {
              tx.abort();
            } catch {
              /* An IndexedDB request may have aborted first. */
            }
          });
        },
      });
      this.timing.openMs = performance.now() - started;
      if (fault === 'hold-after-commit') {
        // Acknowledge only the native open to the harness. The crash test kills
        // this process before compatibility proof is read or writes are admitted.
        this.phase = 'committed-unverified';
        return;
      }
      await this.adopt(db, fault === 'read-abort');
    } catch (error) {
      this.phase = 'failed';
      this.error = String(failure ?? error);
    }
  }

  private async adopt(db: IDBPDatabase<WorkspaceSchema>, abortRead = false) {
    try {
      const started = performance.now();
      const proof = await verifyV6(db, (tx) => {
        if (abortRead) tx.abort();
        return inspect(tx, true, this.extraMetadata);
      });
      this.timing.proofMs = performance.now() - started;
      this.connection?.close();
      this.connection = db;
      this.database = new FixtureDatabase(
        db,
        proof.marker,
        proof.workspace.generation,
      );
      this.repository = new WorkspaceRepository(this.database);
      this.phase = 'ready';
      return proof.image;
    } catch (error) {
      db.close();
      this.phase = 'failed';
      this.error = String(error);
      throw error;
    }
  }

  async snapshot() {
    if (!this.connection || this.phase !== 'ready')
      throw new Error('Cutover still closed');
    return (
      await verifyV6(this.connection, (tx) =>
        inspect(tx, true, this.extraMetadata),
      )
    ).image;
  }

  // Minimal rollback candidate: inspect an already-existing v6 database and
  // admit read-only data. This entry never requests an upgrade or writes.
  async readOnlyV6() {
    const connection = await openExisting();
    try {
      return await verifyV6(connection, (tx) =>
        inspect(tx, true, this.extraMetadata),
      );
    } finally {
      connection.close();
    }
  }

  async seed(boundaryCount = 1): Promise<void> {
    if (
      !Number.isSafeInteger(boundaryCount) ||
      boundaryCount < 1 ||
      boundaryCount > fixtureRowLimit + 1
    )
      throw new Error('Unexpected synthetic fixture size');
    if ((await this.existingVersion()) !== 5)
      throw new Error('Expected a legacy fixture');
    const db = new WorkspaceDatabase(name);
    try {
      const fixture = backupFixture('cutover');
      await db.write(replacementStores, async (tx) => {
        await Promise.all([
          ...Array.from({ length: boundaryCount }, (_, index) =>
            tx.objectStore('tasks').add({
              ...fixture.tasks[0],
              id: index === 0 ? fixture.tasks[0].id : 'cutover-task-' + index,
            }),
          ),
          tx.objectStore('habits').add(fixture.habits[0]),
          tx.objectStore('schedules').add(fixture.schedules[0]),
          tx.objectStore('completions').add(fixture.completions[0]),
          tx.objectStore('sessions').add(fixture.sessions[0]),
          tx.objectStore('settings').add(fixture.settings.workspace!),
          tx.objectStore('activeSession').add({
            id: 'active',
            sessionId: 'paused-v5',
            type: 'timer',
            status: 'paused',
            startedAt: fixture.exportedAt,
            resumedAt: null,
            accumulatedActiveMs: 1000,
            plannedDurationMs: 300_000,
            taskId: null,
            taskTitleSnapshot: null,
          }),
          tx.objectStore('cycle').add({
            id: 'cycle',
            completedFocusSessions: 2,
            pendingBreak: null,
          }),
        ]);
        const metadata = tx.objectStore('metadata');
        const original = await metadata.get('workspace');
        if (!original) throw new Error('Missing workspace');
        await metadata.put({
          ...original,
          generation: 1,
          preferences: fixture.settings.preferences,
        });
      });
      await db.run(['metadata'], 'readwrite', async (tx) => {
        await read(
          unwrap(tx).objectStore('metadata').add({
            id: 'receipt:clear:cutover-fixture',
            kind: 'clear-workspace',
            generation: 1,
          }),
        );
      });
    } finally {
      db.close();
    }
  }

  generation() {
    if (!this.repository || this.phase !== 'ready')
      throw new Error('Cutover still closed');
    return this.repository.readMetadata();
  }

  async portableBackup() {
    const v5 =
      this.phase === 'prepared' ? new WorkspaceDatabase(name) : undefined;
    const repository = v5 ? new WorkspaceRepository(v5) : this.repository;
    if (!repository || (this.phase !== 'prepared' && this.phase !== 'ready'))
      throw new Error('Cutover still closed');
    try {
      return await decodeBackupFile(
        await repository.exportBackup(backupFixture().exportedAt),
      );
    } finally {
      v5?.close();
    }
  }

  async retainedReceipt() {
    if (!this.repository || this.phase !== 'ready')
      throw new Error('Cutover still closed');
    return this.repository.wasWorkspaceCleared({
      id: 'cutover-fixture',
      generation: 0,
    });
  }

  async changeIncarnationForTest(): Promise<void> {
    if (!this.connection || this.phase !== 'ready')
      throw new Error('Cutover still closed');
    const tx = this.connection.transaction('metadata', 'readwrite');
    const native = unwrap(tx);
    const { marker } = await readAuthority(native);
    await read(
      native
        .objectStore('metadata')
        .put({ ...marker, incarnationId: crypto.randomUUID() }),
    );
    await tx.done;
  }

  async currentV5Open(): Promise<string> {
    const db = new WorkspaceDatabase(name);
    try {
      return 'opened:' + (await db.open()).version;
    } catch (error) {
      return error instanceof DOMException ? error.name : String(error);
    } finally {
      db.close();
    }
  }

  async corruptV5ForTest(): Promise<void> {
    if ((await this.existingVersion()) !== 5)
      throw new Error('Expected a legacy fixture');
    const db = new WorkspaceDatabase(name);
    try {
      await db.run(['tasks'], 'readwrite', async (tx) => {
        await read(
          unwrap(tx).objectStore('tasks').add({ id: 'invalid-cutover-row' }),
        );
      });
    } finally {
      db.close();
    }
  }

  async addTask(id: string, generation: number): Promise<void> {
    if (!this.repository || this.phase !== 'ready')
      throw new Error('Cutover still closed');
    const task = { ...backupFixture(id).tasks[0], id, deletedAt: null };
    await this.repository.tasks.add(task, generation);
  }

  async advanceGeneration(): Promise<void> {
    if (!this.database || this.phase !== 'ready')
      throw new Error('Cutover still closed');
    await this.database.write(['metadata'], async (tx) => {
      const store = tx.objectStore('metadata');
      const metadata = await store.get('workspace');
      if (!metadata) throw new Error('Missing workspace');
      // Simulate an epoch transition without replacing or deleting any rows.
      await store.put({ ...metadata, generation: metadata.generation + 1 });
    });
  }
}

declare global {
  interface Window {
    doopCutover: CutoverProbe;
    doopLegacyEvents: string[];
  }
}
