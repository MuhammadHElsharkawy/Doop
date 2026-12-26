import { isIsoInstant } from '../../src/app/core/clock/local-date';
import type {
  WorkspaceMetadata,
  PomodoroCycle,
  WorkspaceRecords,
} from '../../src/app/core/domain/workspace-records';
import { defaultPreferences } from '../../src/app/core/preferences/preferences.contract';
import { replacementStores } from '../../src/app/core/persistence/workspace.repository';
import { recordValidators } from '../../src/app/core/persistence/record-validation';
import { encodePortable, portableFromLegacy } from '../portable-v3/codec';
import {
  schema,
  collections,
  protocol,
  type Head,
  type Witness,
} from '../portable-v3/candidate-layout';
import { taskDraftPrefix } from '../../src/app/core/persistence/task-title-draft-key';
import { taskWrites } from '../portable-v3/task-packing';
import {
  inspect as inspectPinned,
  portableExport,
  sameWitness,
} from '../pinned-fallback/read-only';
import { serviceRoot } from '../compatible-service/admission';
import { read, verifyLayout } from './v6-compatibility';
import { inspect } from './browser-entry';

const databaseName = 'doop-workspace';
const mixedRowLimit = 8192;
const sealedKey = (request: string) => 'receipt:cutover:' + request;
const sealedIntent = (request: string, head: Head) =>
  JSON.stringify({ request, workspace: head.data.workspace });
type Proof = {
  workspace: WorkspaceMetadata;
  expiresAt: number;
  controlKey: string;
  accepts: (entry: unknown) => boolean;
};
type AssertAdmission = (tx: IDBTransaction, request: string) => Promise<Proof>;
export type CandidateFault =
  | 'none'
  | 'quota'
  | 'hold'
  | 'invalid'
  | 'missing-marker'
  | 'verification'
  | 'version';
type Phase =
  | 'idle'
  | 'prepared'
  | 'waiting'
  | 'blocked'
  | 'migrating'
  | 'staged'
  | 'verifying'
  | 'committed'
  | 'failed'
  | 'cancelling'
  | 'cancelled';

function openExisting(): Promise<IDBDatabase> {
  const request = indexedDB.open(databaseName);
  request.onupgradeneeded = () => request.transaction?.abort();
  return read(request);
}
function transactionDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () =>
      reject(tx.error ?? new Error('Native transaction aborted'));
  });
}

async function review(
  tx: IDBTransaction,
  request: string,
  assert: AssertAdmission,
) {
  // All v5 authority reads use the same native transaction.
  const proof = await assert(tx, request);
  verifyLayout(tx.db, tx);
  const { rows } = await inspect(
    tx,
    false,
    (row) => isDraftKey(row) || proof.accepts(row),
    mixedRowLimit,
  );
  const stores = new Map(rows);
  const metadata = stores.get('metadata') ?? [];
  const foreign = metadata.filter(
    (row) =>
      !recordValidators.metadata(row) &&
      !proof.accepts(row) &&
      !clearReceipt(row, proof.workspace.generation),
  );
  if (foreign.some(isDraftKey))
    throw new Error('Review device-local task drafts before cutover');
  const settings = stores.get('settings') ?? [];
  const cycle = stores.get('cycle') ?? [];
  if (
    foreign.length ||
    metadata.filter(recordValidators.metadata).length !== 1 ||
    settings.length > 1 ||
    !settings.every(recordValidators.settings) ||
    cycle.length > 1 ||
    !cycle.every(recordValidators.cycle)
  )
    throw new Error('Unsupported local evidence or candidate records');
  const focusCycle = (cycle[0] as PomodoroCycle | undefined) ?? null;
  return {
    rows,
    stores,
    workspace: proof.workspace,
    expiresAt: proof.expiresAt,
    focusCycle,
    receipts: metadata.filter(
      (row) =>
        (proof.accepts(row) || clearReceipt(row, proof.workspace.generation)) &&
        (row as { id?: string }).id !== proof.controlKey,
    ),
  };
}
function isDraftKey(value: unknown) {
  return (
    !!value &&
    typeof value === 'object' &&
    'id' in value &&
    typeof value.id === 'string' &&
    value.id.startsWith(taskDraftPrefix)
  );
}
function clearReceipt(value: unknown, generation: number) {
  if (value === null || typeof value !== 'object') return false;
  const row = value as Record<string, unknown>;
  return (
    Object.keys(row).length === 3 &&
    typeof row['id'] === 'string' &&
    row['id'].startsWith('receipt:clear:') &&
    row['id'].length > 'receipt:clear:'.length &&
    row['kind'] === 'clear-workspace' &&
    typeof row['generation'] === 'number' &&
    Number.isSafeInteger(row['generation']) &&
    row['generation'] > 0 &&
    row['generation'] <= generation
  );
}
type Source = Awaited<ReturnType<typeof review>>;
function project(
  source: Source,
  exportedAt: string,
  identity: { lineageId: string; snapshotId: string },
) {
  if (!isIsoInstant(exportedAt)) throw new Error('Invalid adoption timestamp');
  const base = <K extends keyof WorkspaceRecords>(key: K) =>
    (source.stores.get(key) ?? []) as WorkspaceRecords[K][];
  const model = portableFromLegacy(
    {
      format: 'doop-backup',
      version: 2,
      exportedAt,
      tasks: base('tasks'),
      habits: base('habits'),
      schedules: base('schedules'),
      completions: base('completions'),
      sessions: base('sessions'),
      settings: {
        preferences: source.workspace.preferences ?? defaultPreferences,
        workspace: base('settings')[0] ?? null,
      },
    },
    { ...identity, sourceRevision: source.workspace.revision },
  );
  model.extensions.focusCycle = source.focusCycle && {
    completedFocusSessions: source.focusCycle.completedFocusSessions,
    pendingBreak: source.focusCycle.pendingBreak,
  };
  // Run the approved codec checks before any native versionchange starts.
  encodePortable(model);
  return model;
}
type Model = ReturnType<typeof project>;
type Plan = {
  request: string;
  fingerprint: string;
  model: Model;
  head: Head;
  receipts: unknown[];
};

async function populate(
  db: IDBDatabase,
  tx: IDBTransaction,
  plan: Plan,
  fault: CandidateFault,
  staged: () => void,
) {
  for (const name of [...db.objectStoreNames]) db.deleteObjectStore(name);
  for (const { name, indexes } of schema.stores) {
    const store = db.createObjectStore(name);
    for (const { name: index, keyPath, unique, multiEntry } of indexes)
      store.createIndex(index, keyPath, { unique, multiEntry });
  }
  for (const { name, scope, key } of collections) {
    const store = tx.objectStore(name);
    let last: IDBRequest | undefined;
    if (name === 'tasks') {
      for (const [id, row] of taskWrites(plan.model.base.tasks))
        last = store.add(row, id);
    } else {
      const rows = (
        plan.model[scope] as unknown as Record<
          string,
          Record<string, unknown>[]
        >
      )[name];
      for (const value of rows) last = store.add({ value }, String(value[key]));
    }
    if (last) await read(last);
  }
  const local = tx.objectStore('deviceLocal');
  if (fault === 'invalid')
    encodePortable({
      ...plan.model,
      base: { ...plan.model.base, tasks: [{ id: 'malformed' }] },
    });
  const witness: Witness = {
    incarnation: plan.head.incarnation,
    generation: plan.head.generation,
    revision: plan.head.revision,
  };
  for (const item of plan.receipts) {
    const { id } = item as { id: string };
    await read(
      local.add({ intent: JSON.stringify(item), witness }, 'receipt:' + id),
    );
  }
  await read(
    local.add(
      { intent: sealedIntent(plan.request, plan.head), witness },
      sealedKey(plan.request),
    ),
  );
  const control = tx.objectStore('control');
  if (fault !== 'missing-marker') await read(control.add(plan.head, 'head'));
  const written = (await read(control.get('head'))) as Head | undefined;
  if (written?.protocol !== protocol || !sameWitness(written, plan.head))
    throw new Error('Committed marker required');
  staged();
  if (fault === 'quota')
    throw new DOMException('Injected quota error', 'QuotaExceededError');
  if (fault === 'hold') {
    const until = performance.now() + 30_000;
    while (performance.now() < until) await read(control.get('head'));
    throw new Error('Termination fixture expired');
  }
}

export class PreparedCutover {
  phase: Phase = 'idle';
  failure = '';
  exclusiveMs = 0;
  private plan?: Plan;
  private pending = false;
  private cancellation = false;
  private admission?: { request: string; witness: Witness };

  constructor(private readonly assert: AssertAdmission) {}

  async prepare(request: string) {
    if (this.pending || this.admission)
      throw new Error('Another cutover is active');
    this.failure = '';
    this.plan = undefined;
    const db = await openExisting();
    try {
      if (db.version !== 5) throw new Error('Expected opened v5');
      const tx = db.transaction([...replacementStores], 'readonly');
      const done = transactionDone(tx);
      void done.catch(() => undefined);
      const source = await review(tx, request, this.assert);
      await done;
      const model = project(source, new Date().toISOString(), {
        lineageId: crypto.randomUUID(),
        snapshotId: crypto.randomUUID(),
      });
      const { workspace, exportedAt, settings } = {
        workspace: model.workspace,
        exportedAt: model.base.exportedAt,
        settings: model.base.settings,
      };
      const head: Head = {
        protocol,
        incarnation: crypto.randomUUID(),
        generation: source.workspace.generation + 1,
        revision: source.workspace.revision + 1,
        data: {
          workspace,
          exportedAt,
          settings,
          habitOrder: null,
          focusCycle: model.extensions.focusCycle,
          focusCueSettings: null,
        },
      };
      this.plan = {
        request,
        model,
        head,
        receipts: source.receipts,
        fingerprint: JSON.stringify(source.rows),
      };
      this.phase = 'prepared';
      return { model, head };
    } finally {
      db.close();
    }
  }

  cancelPending(request: string) {
    if (
      this.plan?.request !== request ||
      this.admission ||
      !['prepared', 'waiting', 'blocked', 'migrating', 'staged'].includes(
        this.phase,
      )
    )
      throw new Error('Stale or committed cutover cannot be cancelled');
    this.cancellation = true;
    this.phase = this.pending ? 'cancelling' : 'cancelled';
    if (!this.pending) this.plan = undefined;
  }

  async commit(request: string, fault: CandidateFault = 'none') {
    const plan = this.plan;
    if (
      this.pending ||
      this.phase !== 'prepared' ||
      !plan ||
      plan.request !== request
    )
      throw new Error('Stale or unprepared cutover');
    this.pending = true;
    this.cancellation = false;
    this.phase = 'waiting';
    let cause: unknown;
    try {
      const opening = indexedDB.open(
        databaseName,
        fault === 'version' ? 7 : schema.version,
      );
      opening.onblocked = () => {
        if (!this.cancellation) this.phase = 'blocked';
      };
      opening.onupgradeneeded = (event) => {
        const tx = opening.transaction!;
        this.phase = 'migrating';
        const started = performance.now();
        void (async () => {
          if (
            event.oldVersion !== 5 ||
            opening.result.version !== schema.version
          )
            throw new Error('Unexpected opened version change');
          if (this.cancellation) throw new Error('Admission cancelled');
          const source = await review(tx, request, this.assert);
          if (JSON.stringify(source.rows) !== plan.fingerprint)
            throw new Error('Late historical write changed the sealed source');
          await populate(opening.result, tx, plan, fault, () => {
            this.phase = 'staged';
          });
          if (this.cancellation || Date.now() >= source.expiresAt)
            throw new Error('Admission cancelled or expired');
          this.exclusiveMs = performance.now() - started;
        })().catch((error) => {
          cause = error;
          try {
            tx.abort();
          } catch {
            /* Already aborted. */
          }
        });
      };
      const opened = await read(opening);
      opened.close();
      this.phase = 'verifying';
      if (fault === 'verification')
        throw new Error('Injected lost verification');
      await this.verify(request, plan.head);
    } catch (error) {
      this.failure = String(cause ?? error);
      this.phase = this.cancellation ? 'cancelled' : 'failed';
      throw cause ?? error;
    } finally {
      this.pending = false;
      this.plan = undefined;
    }
  }

  async verify(request: string, expected?: Witness) {
    const witness = (
      await inspectPinned(databaseName, new AbortController().signal)
    ).witness;
    if (expected && !sameWitness(expected, witness))
      throw new Error('Wrong committed authority');
    const db = await openExisting();
    try {
      if (db.version !== schema.version) throw new Error('Expected actual v6');
      await this.checkSeal(db, request, witness, 'readonly');
      this.admission = { request, witness };
      this.phase = 'committed';
    } finally {
      db.close();
    }
  }

  private async checkSeal(
    db: IDBDatabase,
    request: string,
    expected: Witness,
    mode: IDBTransactionMode,
  ) {
    const tx = db.transaction(['control', 'deviceLocal'], mode);
    const done = transactionDone(tx);
    void done.catch(() => undefined);
    const local = tx.objectStore('deviceLocal');
    try {
      const head = (await read(tx.objectStore('control').get('head'))) as
        Head | undefined;
      if (!head || head.protocol !== protocol || !sameWitness(expected, head))
        throw new Error('Committed admission receipt or authority differs');
      await serviceRoot(tx, request, head);
      if (mode === 'readwrite')
        await read(
          local.put(
            { intent: request, witness: expected },
            'receipt:writer-probe',
          ),
        );
      await done;
    } catch (error) {
      try {
        tx.abort();
      } catch {
        /* Already aborted. */
      }
      await done.catch(() => undefined);
      throw error;
    }
  }

  async writerProbe() {
    if (!this.admission) throw new Error('Writer not admitted');
    const db = await openExisting();
    try {
      if (db.version !== schema.version) throw new Error('Expected actual v6');
      await this.checkSeal(
        db,
        this.admission.request,
        this.admission.witness,
        'readwrite',
      );
    } finally {
      db.close();
    }
  }

  async canonical() {
    if (!this.admission) throw new Error('Writer not admitted');
    return (
      await portableExport(
        databaseName,
        this.admission.witness,
        new AbortController().signal,
      )
    ).text();
  }
}
