import { openDB, type IDBPDatabase, type IDBPTransaction } from 'idb';
import type { IsoInstant } from '../clock/local-date';
import type { DevelopmentTransaction } from '../workspace-v6/development-workspace';
import { createRecordId } from '../domain/record-id';
import { validScheduleHistory } from '../domain/habit-history';
import type { WorkspaceRecords } from '../domain/workspace-records';
import {
  defaultPreferences,
  type Preferences,
} from '../preferences/preferences.service';
import {
  InvalidRecordError,
  recordValidators,
  restoreMissingMetadataRevision,
  upgradeLegacyHabit,
} from '../persistence/record-validation';

export type Store = keyof WorkspaceRecords;
type StoreIndexes = {
  completions: { byOccurrence: [string, string] };
  schedules: { byHabit: string };
};
export type WorkspaceSchema = {
  [K in Store]: {
    key: string;
    value: WorkspaceRecords[K];
  } & (K extends keyof StoreIndexes ? { indexes: StoreIndexes[K] } : object);
};

const stores = [
  'tasks',
  'habits',
  'schedules',
  'completions',
  'sessions',
  'activeSession',
  'cycle',
  'settings',
] as const satisfies readonly Store[];

export const workspaceVersion = 5;
type ConnectionStatus =
  'loading' | 'ready' | 'blocked' | 'connection-error' | 'migration-error';
type OperationStatus =
  | 'invalid-record'
  | 'invalid-record-write'
  | 'read-error'
  | 'write-error'
  | 'quota-error';
export type StorageStatus = ConnectionStatus | OperationStatus;

export class StaleWorkspaceError extends Error {
  constructor() {
    super('Workspace changed. Refresh before writing again.');
  }
}

export type WorkspaceWriteTransaction = IDBPTransaction<
  WorkspaceSchema,
  Store[],
  'readwrite'
>;

interface OperationFailure {
  status: OperationStatus;
  retryRead?: () => Promise<unknown>;
}

function errorName(error: unknown): unknown {
  return typeof error === 'object' && error !== null && 'name' in error
    ? error.name
    : undefined;
}

async function migrate(
  database: IDBPDatabase<WorkspaceSchema>,
  oldVersion: number,
  tx: IDBPTransaction<WorkspaceSchema, Store[], 'versionchange'>,
  legacyPreferences: () => Preferences | null,
): Promise<void> {
  if (oldVersion < 1) {
    for (const name of stores)
      database.createObjectStore(name, { keyPath: 'id' });
  }
  if (oldVersion < 2) {
    tx.objectStore('completions').createIndex(
      'byOccurrence',
      ['habitId', 'scheduledDate'],
      { unique: true },
    );
  }
  if (oldVersion < 3) {
    const schedules = tx.objectStore('schedules');
    schedules.createIndex('byHabit', 'habitId');
    if (oldVersion > 0) {
      const habits = tx.objectStore('habits');
      const [habitRows, scheduleRows] = await Promise.all([
        habits.getAll(),
        schedules.getAll(),
      ]);
      const upgraded = habitRows.map(upgradeLegacyHabit);
      if (
        !scheduleRows.every(recordValidators.schedules) ||
        !validScheduleHistory(upgraded, scheduleRows)
      ) {
        throw new InvalidRecordError('Invalid legacy schedule history');
      }
      await Promise.all(upgraded.map((habit) => habits.put(habit)));
    }
  }
  if (oldVersion < 4) {
    const metadata = database.createObjectStore('metadata', { keyPath: 'id' });
    await metadata.add({
      id: 'workspace',
      generation: 0,
      revision: 0,
      preferences: legacyPreferences(),
    });
  }
  if (oldVersion === 4 && database.objectStoreNames.contains('metadata')) {
    const metadata = tx.objectStore('metadata');
    const repaired = restoreMissingMetadataRevision(
      await metadata.get('workspace'),
    );
    if (repaired) await metadata.put(repaired);
  }
}

export class WorkspaceDatabase {
  private opening?: Promise<IDBPDatabase<WorkspaceSchema>>;
  private connection?: IDBPDatabase<WorkspaceSchema>;
  private generation = 0;
  private portableOwner?: string;
  private writeGeneration?: number;
  private observedGeneration = 0;
  private needsRefresh = false;
  private phase: ConnectionStatus = 'loading';
  private readonly failures = new Map<unknown, OperationFailure>();

  constructor(
    private readonly name = 'doop-workspace',
    private readonly onStatus: (status: StorageStatus) => void = () =>
      undefined,
    private readonly legacyPreferences: () => Preferences | null = () =>
      defaultPreferences,
    private readonly onStale: () => void = () => undefined,
    private readonly admitWrite?: (
      tx: WorkspaceWriteTransaction,
    ) => Promise<void | (() => Promise<void>)>,
    readonly portableDevelopment?: { copyFrom?: string; ready?: Promise<void> },
  ) {}

  async exportPortable(at: IsoInstant): Promise<Blob> {
    if (!this.portableDevelopment)
      throw new Error('Portable workspace unavailable');
    const adapter = await import('../workspace-v6/development-workspace');
    return adapter.exportDevelopment(
      (await this.open()) as unknown as IDBPDatabase,
      at,
    );
  }

  async openPortableDatabase(): Promise<IDBPDatabase> {
    if (!this.portableDevelopment)
      throw new Error('Portable workspace unavailable');
    return (await this.open()) as unknown as IDBPDatabase;
  }

  open(): Promise<IDBPDatabase<WorkspaceSchema>> {
    return (this.opening ??= this.portableDevelopment?.ready
      ? this.portableDevelopment.ready.then(() => this.connect())
      : this.connect());
  }

  close(): void {
    this.generation++;
    this.connection?.close();
    this.connection = undefined;
    this.opening = undefined;
  }

  observeGeneration(generation: number): void {
    if (generation < this.observedGeneration) return;
    this.observedGeneration = generation;
    this.writeGeneration = generation;
    this.needsRefresh = false;
  }

  async write<Result>(
    names: readonly Store[],
    operation: (tx: WorkspaceWriteTransaction) => Promise<Result>,
    operationKey?: string,
    expected?: number,
  ): Promise<Result> {
    if (this.needsRefresh) throw new StaleWorkspaceError();
    if (
      this.portableDevelopment &&
      [...this.failures.values()].some(
        ({ status }) => status === 'invalid-record' || status === 'read-error',
      )
    )
      throw new InvalidRecordError('Workspace requires protected recovery');
    const generation =
      expected ??
      this.writeGeneration ??
      (await this.run(['metadata'], 'readonly', async (tx) => {
        const metadata = await tx.objectStore('metadata').get('workspace');
        if (!recordValidators.metadata(metadata))
          throw new InvalidRecordError('Invalid workspace metadata');
        this.observeGeneration(metadata.generation);
        return metadata.generation;
      }));
    return this.transact(
      [...new Set<Store>([...names, 'metadata'])],
      'readwrite',
      async (tx) => {
        const store = tx.objectStore('metadata');
        const current = await store.get('workspace');
        if (!recordValidators.metadata(current))
          throw new InvalidRecordError('Invalid workspace metadata');
        if (this.needsRefresh || generation !== current.generation) {
          if (current.generation !== this.writeGeneration) {
            this.observedGeneration = Math.max(
              this.observedGeneration,
              current.generation,
            );
            this.needsRefresh = true;
            this.writeGeneration = undefined;
          }
          throw new StaleWorkspaceError();
        }
        const finishAdmission = this.admitWrite
          ? await this.admitWrite(tx)
          : undefined;
        const result = await operation(tx);
        if (finishAdmission) await finishAdmission();
        const after = await store.get('workspace');
        if (!recordValidators.metadata(after))
          throw new InvalidRecordError('Invalid workspace metadata');
        if (after.revision === current.revision) {
          const next = { ...after, revision: after.revision + 1 };
          if (!recordValidators.metadata(next))
            throw new InvalidRecordError('Workspace revision exhausted');
          await store.put(next);
        }
        return result;
      },
      operationKey,
    ).catch((error: unknown) => {
      if (error instanceof StaleWorkspaceError && this.needsRefresh)
        this.onStale();
      throw error;
    });
  }

  async run<Names extends Store, Mode extends 'readonly' | 'readwrite', Result>(
    names: readonly Names[],
    mode: Mode,
    operation: (
      tx: IDBPTransaction<WorkspaceSchema, Names[], Mode>,
    ) => Promise<Result>,
    operationKey?: string,
  ): Promise<Result> {
    if ((this.admitWrite || this.portableDevelopment) && mode === 'readwrite')
      throw new Error('Use the generation-fenced write API');
    return this.transact(names, mode, operation, operationKey);
  }

  private async transact<
    Names extends Store,
    Mode extends 'readonly' | 'readwrite',
    Result,
  >(
    names: readonly Names[],
    mode: Mode,
    operation: (
      tx: IDBPTransaction<WorkspaceSchema, Names[], Mode>,
    ) => Promise<Result>,
    operationKey?: string,
  ): Promise<Result> {
    const database = await this.open();
    const key = operationKey ?? operation;
    const previousFailure = this.failures.get(key);
    try {
      const adapter = this.portableDevelopment
        ? await import('../workspace-v6/development-workspace')
        : undefined;
      const tx = adapter
        ? (database as unknown as IDBPDatabase).transaction(
            adapter.developmentScopes(names, mode === 'readwrite'),
            mode,
          )
        : database.transaction([...names], mode);
      void tx.done.catch(() => undefined);
      let result: Result;
      try {
        if (adapter) {
          const view = await adapter.developmentView(
            tx as unknown as DevelopmentTransaction,
            (this.portableOwner ??= createRecordId()),
          );
          result = await operation(
            view as unknown as IDBPTransaction<WorkspaceSchema, Names[], Mode>,
          );
          await view.finish();
        } else {
          result = await operation(
            tx as IDBPTransaction<WorkspaceSchema, Names[], Mode>,
          );
        }
        await tx.done;
      } catch (error) {
        try {
          tx.abort();
        } catch {
          // The transaction may already be aborted or completed.
        }
        await tx.done.catch(() => undefined);
        throw error;
      }
      if (previousFailure && this.failures.get(key) === previousFailure) {
        this.failures.delete(key);
        this.report();
      }
      return result;
    } catch (error) {
      const name = errorName(error);
      if (
        name !== 'ConstraintError' &&
        !(error instanceof StaleWorkspaceError)
      ) {
        const status =
          error instanceof InvalidRecordError
            ? mode === 'readonly'
              ? 'invalid-record'
              : 'invalid-record-write'
            : name === 'QuotaExceededError'
              ? 'quota-error'
              : mode === 'readwrite'
                ? 'write-error'
                : 'read-error';
        this.failures.set(key, {
          status,
          retryRead:
            mode === 'readonly'
              ? () => this.run(names, mode, operation, operationKey)
              : undefined,
        });
        this.report();
      }
      throw error;
    }
  }

  private report(phase = this.phase): void {
    this.phase = phase;
    const failure = this.failures.values().next().value;
    this.onStatus(phase === 'ready' && failure ? failure.status : phase);
  }

  private async connect(): Promise<IDBPDatabase<WorkspaceSchema>> {
    const generation = this.generation;
    let migrationFailure: unknown;
    this.report('loading');
    try {
      const development = this.portableDevelopment;
      const adapter = development
        ? await import('../workspace-v6/development-workspace')
        : undefined;
      const legacyRows =
        adapter && development?.copyFrom
          ? await adapter.readLegacyForCopy(development.copyFrom, this.name)
          : undefined;
      const database = await openDB<WorkspaceSchema>(
        this.name,
        adapter ? 6 : workspaceVersion,
        {
          upgrade: (database, oldVersion, _newVersion, tx) => {
            void tx.done.catch(() => undefined);
            if (adapter && oldVersion !== 0) {
              migrationFailure = new InvalidRecordError(
                'Development workspace already belongs to a different schema',
              );
              tx.abort();
              return;
            }
            const initialization = adapter
              ? adapter.initializeDevelopment(
                  database as unknown as IDBPDatabase,
                  tx as unknown as DevelopmentTransaction,
                  this.legacyPreferences(),
                  legacyRows,
                )
              : migrate(database, oldVersion, tx, this.legacyPreferences);
            void initialization.catch((error: unknown) => {
              migrationFailure = error;
              try {
                tx.abort();
              } catch {
                // An IndexedDB request can already have aborted the upgrade.
              }
            });
          },
          blocked: () => {
            if (generation === this.generation) this.report('blocked');
          },
          blocking: () => {
            if (generation !== this.generation) return;
            this.close();
            this.report('connection-error');
          },
          terminated: () => {
            if (generation !== this.generation) return;
            this.close();
            this.report('connection-error');
          },
        },
      );
      if (generation !== this.generation) {
        database.close();
        throw new DOMException('Database connection was closed', 'AbortError');
      }
      try {
        if (adapter)
          await adapter.verifyDevelopment(database as unknown as IDBPDatabase);
      } catch (error) {
        database.close();
        throw error;
      }
      this.connection = database;
      this.report('ready');
      return database;
    } catch (error) {
      if (generation === this.generation) {
        this.report(
          migrationFailure instanceof InvalidRecordError
            ? 'migration-error'
            : 'connection-error',
        );
      }
      throw migrationFailure ?? error;
    }
  }

  async retry(): Promise<void> {
    if (this.connection) {
      await this.failures.values().next().value?.retryRead?.();
      return;
    }
    await this.retryConnection();
  }

  async retryConnection(): Promise<void> {
    if (this.connection) return;
    const pending = this.opening;
    if (pending) {
      try {
        await pending;
        return;
      } catch {
        if (this.opening === pending) this.opening = undefined;
      }
    }
    await this.open();
  }

  resetOperationFailures(): void {
    this.failures.clear();
    this.report();
  }
}
