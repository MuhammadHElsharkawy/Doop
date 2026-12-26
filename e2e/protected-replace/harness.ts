import type { IDBPTransaction } from 'idb';
import { toIsoInstant } from '../../src/app/core/clock/local-date';
import {
  WorkspaceDatabase,
  type Store,
  type WorkspaceSchema,
} from '../../src/app/core/database/workspace-database';
import type { WorkspaceRecords } from '../../src/app/core/domain/workspace-records';
import {
  decodeBackupFile,
  encodeBackup,
  maxBackupBytes,
  type BackupV2,
} from '../../src/app/core/persistence/backup';
import { recordValidators } from '../../src/app/core/persistence/record-validation';
import {
  replacementStores,
  replaceWorkspaceRecords,
  WorkspaceRepository,
} from '../../src/app/core/persistence/workspace.repository';

type FocusEvidence = 'idle' | 'uncertain' | 'completion-pending' | 'owned';
type Stamp = { generation: number; revision: number };
type Intent = {
  id: string;
  inputHash: string;
  targetHash: string;
  source: Stamp;
};
type Claim = Intent & { attempt: string };
type Binding = {
  id: string;
  inputHash: string;
  outcome: 'pending' | 'aborted';
};
type Control = {
  id: 'h2c2-control';
  revision: number;
  focus: FocusEvidence;
  pending: Claim | null;
};
type Receipt = {
  id: string;
  inputHash: string;
  targetHash: string;
  committed: Stamp;
  verified: boolean;
};
type HarnessSchema = Omit<WorkspaceSchema, 'metadata'> & {
  metadata: {
    key: string;
    value: WorkspaceRecords['metadata'] | Control | Receipt | Binding;
  };
};
type Mode = 'readonly' | 'readwrite';
type Tx<M extends Mode> = IDBPTransaction<WorkspaceSchema, Store[], M>;
export type Outcome = 'committed' | 'aborted' | 'unknown' | 'missing';
export type FaultPoint =
  'after-claim' | 'before-receipt' | 'after-commit' | 'verify';
type Handle = {
  createWritable(): Promise<{
    write(file: Blob): Promise<void>;
    close(): Promise<void>;
    abort(): Promise<void>;
  }>;
  getFile(): Promise<Blob>;
};
export type Picker = () => Promise<Handle>;
type Plan = { readonly id: string };
type Prepared = {
  intent: Intent;
  backup: BackupV2;
  safetyFile: Blob;
  verified: boolean;
  writing: boolean;
};

const at = toIsoInstant(new Date('2026-03-08T00:00:00.000Z'));
const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export function disposableName(): string {
  return 'doop-h2c2-' + crypto.randomUUID();
}

export function browserPicker(): Promise<Handle> {
  const browser = globalThis as typeof globalThis & {
    showSaveFilePicker?: (options: {
      suggestedName: string;
    }) => Promise<Handle>;
  };
  if (!browser.isSecureContext || !browser.showSaveFilePicker)
    throw new Error('save-picker-unavailable');
  return browser.showSaveFilePicker({
    suggestedName: 'doop-h2c2-safety-' + crypto.randomUUID() + '.json',
  });
}

function requireIsolation(name: string): void {
  if (
    !name.startsWith('doop-h2c2-') ||
    !uuid.test(name.slice('doop-h2c2-'.length))
  )
    throw new Error('unexpected-database-name');
  if (typeof document === 'undefined') {
    if (globalThis.indexedDB?.constructor.name !== 'FDBFactory')
      throw new Error('expected-fake-indexeddb');
    return;
  }
  if (
    !/^http:\/\/127\.0\.0\.1:\d+$/.test(location.origin) ||
    document
      .querySelector('meta[name="doop-h2c2"]')
      ?.getAttribute('content') !== location.origin
  )
    throw new Error('unexpected-storage-origin');
}

function meta<M extends Mode>(tx: Tx<M>) {
  // These extra rows exist only in disposable databases. No index or schema change.
  return (
    tx as unknown as IDBPTransaction<HarnessSchema, Store[], M>
  ).objectStore('metadata');
}

async function readState<M extends Mode>(tx: Tx<M>) {
  const [workspace, control] = await Promise.all([
    meta(tx).get('workspace'),
    meta(tx).get('h2c2-control'),
  ]);
  if (
    !recordValidators.metadata(workspace) ||
    control?.id !== 'h2c2-control' ||
    !('pending' in control)
  )
    throw new Error('invalid-prototype-state');
  if (!Number.isSafeInteger(control.revision) || control.revision < 0)
    throw new Error('invalid-prototype-revision');
  return {
    workspace,
    control,
    stamp: { generation: workspace.generation, revision: control.revision },
  };
}

function same(left: Stamp, right: Stamp): boolean {
  return (
    left.generation === right.generation && left.revision === right.revision
  );
}

async function requireIdle<M extends Mode>(
  tx: Tx<M>,
  control: Control,
): Promise<void> {
  const [activeCount, cycles] = await Promise.all([
    tx.objectStore('activeSession').count(),
    tx.objectStore('cycle').getAll(undefined, 2),
  ]);
  if (
    control.focus !== 'idle' ||
    activeCount !== 0 ||
    cycles.length > 1 ||
    cycles.some(
      (cycle) => !recordValidators.cycle(cycle) || cycle.pendingBreak !== null,
    )
  )
    throw new Error('focus-not-verified-idle');
}

async function hash(input: BufferSource): Promise<string> {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', input));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join(
    '',
  );
}

function ordered<T extends { id: string }>(records: T[]): T[] {
  return records
    .slice()
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

function contentHash(backup: BackupV2): Promise<string> {
  // Check exportability before committing. JSON property order and collection
  // traversal are representation details, while nested array order is preserved.
  const json = encodeBackup({
    ...backup,
    exportedAt: at,
    tasks: ordered(backup.tasks),
    habits: ordered(backup.habits),
    schedules: ordered(backup.schedules),
    completions: ordered(backup.completions),
    sessions: ordered(backup.sessions),
  });
  const canonical = JSON.stringify(JSON.parse(json), (_key, value: unknown) =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(
          Object.entries(value).sort(([a], [b]) =>
            a < b ? -1 : a > b ? 1 : 0,
          ),
        )
      : value,
  );
  return hash(new TextEncoder().encode(canonical));
}

async function sameBytes(expected: Blob, actual: Blob): Promise<boolean> {
  if (expected.size !== actual.size) return false;
  const chunk = 256 * 1024;
  for (let offset = 0; offset < expected.size; offset += chunk) {
    const [left, right] = await Promise.all([
      expected.slice(offset, offset + chunk).arrayBuffer(),
      actual.slice(offset, offset + chunk).arrayBuffer(),
    ]);
    const bytes = new Uint8Array(right);
    if (new Uint8Array(left).some((byte, index) => byte !== bytes[index]))
      return false;
  }
  return true;
}

export class ProtectedReplaceHarness {
  private readonly repository: WorkspaceRepository;
  private readonly plans = new WeakMap<Plan, Prepared>();
  private readonly channel?: BroadcastChannel;

  static async open(name: string, fault?: (point: FaultPoint) => void) {
    requireIsolation(name);
    const existing = (await indexedDB.databases()).find(
      (entry) => entry.name === name,
    );
    if (existing && existing.version !== 5)
      throw new Error('unexpected-database-version');
    const database = new WorkspaceDatabase(name);
    try {
      const opened = await database.open();
      if (opened.name !== name || opened.version !== 5)
        throw new Error('unexpected-disposable-database');
      await database.run(replacementStores, 'readwrite', async (tx) => {
        const store = tx.objectStore('metadata');
        if ((await store.get('h2c2-control')) === undefined) {
          if (existing) throw new Error('missing-prototype-control');
          // Only a freshly created fixture can attest to initially idle Focus.
          await meta(tx).add({
            id: 'h2c2-control',
            revision: 0,
            focus: 'idle',
            pending: null,
          });
        }
      });
      return new ProtectedReplaceHarness(database, name, fault);
    } catch (error) {
      database.close();
      throw error;
    }
  }

  private constructor(
    private readonly db: WorkspaceDatabase,
    name: string,
    private readonly fault?: (point: FaultPoint) => void,
  ) {
    this.repository = new WorkspaceRepository(db);
    if (
      typeof document !== 'undefined' &&
      typeof BroadcastChannel !== 'undefined'
    )
      this.channel = new BroadcastChannel(name);
  }

  close(): void {
    this.channel?.close();
    this.db.close();
  }

  onCommit(listener: (generation: number) => void): void {
    if (this.channel)
      this.channel.onmessage = (message: MessageEvent<number>) =>
        listener(message.data);
  }

  async view() {
    return this.db.run(replacementStores, 'readonly', async (tx) => {
      const { stamp, workspace } = await readState(tx);
      const [
        tasks,
        habits,
        schedules,
        completions,
        sessions,
        settings,
        active,
        cycle,
      ] = await Promise.all([
        tx.objectStore('tasks').getAll(),
        tx.objectStore('habits').getAll(),
        tx.objectStore('schedules').getAll(),
        tx.objectStore('completions').getAll(),
        tx.objectStore('sessions').getAll(),
        tx.objectStore('settings').get('settings'),
        tx.objectStore('activeSession').get('active'),
        tx.objectStore('cycle').get('cycle'),
      ]);
      return {
        stamp,
        workspace,
        tasks,
        habits,
        schedules,
        completions,
        sessions,
        settings,
        active,
        cycle,
      };
    });
  }

  // Synthetic write boundary used by every prototype mutation outside Replace.
  async edit<K extends Exclude<Store, 'metadata'>>(
    expected: Stamp,
    store: K,
    record: WorkspaceRecords[K],
    focus?: FocusEvidence,
  ): Promise<void> {
    if (!recordValidators[store](record))
      throw new Error('invalid-fixture-record');
    await this.writeFixture(expected, async (tx, state) => {
      if (
        store === 'activeSession' &&
        (state.control.focus !== 'idle' ||
          (await tx.objectStore('activeSession').count()) !== 0)
      )
        throw new Error('focus-owner-conflict');
      await tx.objectStore(store).put(record);
      return { ...state.control, focus: focus ?? state.control.focus };
    });
  }

  async setFocus(expected: Stamp, focus: FocusEvidence): Promise<void> {
    await this.writeFixture(expected, async (_tx, state) => ({
      ...state.control,
      focus,
    }));
  }

  async setPreferences(
    expected: Stamp,
    preferences: NonNullable<WorkspaceRecords['metadata']['preferences']>,
  ): Promise<void> {
    await this.writeFixture(expected, async (tx, state) => {
      await tx.objectStore('metadata').put({ ...state.workspace, preferences });
      return state.control;
    });
  }

  private async writeFixture(
    expected: Stamp,
    update: (
      tx: Tx<'readwrite'>,
      state: Awaited<ReturnType<typeof readState>>,
    ) => Promise<Control>,
  ): Promise<void> {
    await this.db.run(replacementStores, 'readwrite', async (tx) => {
      const state = await readState(tx);
      if (state.control.pending) throw new Error('restore-pending');
      if (!same(state.stamp, expected)) throw new Error('stale-write');
      const control = await update(tx, state);
      await meta(tx).put({
        ...control,
        revision: this.nextRevision(state.control),
      });
    });
  }

  private nextRevision(control: Control): number {
    const next = control.revision + 1;
    if (!Number.isSafeInteger(next))
      throw new Error('prototype-revision-exhausted');
    return next;
  }

  async prepare(input: Blob, id: string = crypto.randomUUID()): Promise<Plan> {
    if (!uuid.test(id)) throw new Error('invalid-operation-id');
    if (input.size > maxBackupBytes) throw new Error('too-large');
    const bytes = await input.arrayBuffer();
    // Decode and identify one captured payload, even if the selected file changes later.
    const decoded = await decodeBackupFile(new Blob([bytes]));
    if (!decoded.ok) throw new Error(decoded.reason);
    const [inputHash, targetHash] = await Promise.all([
      hash(bytes),
      contentHash(decoded.backup),
    ]);
    const source = await this.idleStamp();
    const safetyFile = await this.repository.exportBackup(at);
    if (!same(source, await this.idleStamp()))
      throw new Error('stale-snapshot');
    const plan = Object.freeze({ id });
    this.plans.set(plan, {
      intent: { id, source, inputHash, targetHash },
      backup: decoded.backup,
      safetyFile,
      verified: false,
      writing: false,
    });
    return plan;
  }

  private async idleStamp(): Promise<Stamp> {
    return this.db.run(replacementStores, 'readonly', async (tx) => {
      const state = await readState(tx);
      if (state.control.pending) throw new Error('restore-pending');
      await requireIdle(tx, state.control);
      return state.stamp;
    });
  }

  private prepared(plan: Plan): Prepared {
    const parsed = this.plans.get(plan);
    if (!parsed) throw new Error('unrecognized-plan');
    return parsed;
  }

  async verifySafetyFile(plan: Plan, picker: Picker): Promise<void> {
    const prepared = this.prepared(plan);
    if (prepared.writing) throw new Error('safety-write-pending');
    prepared.writing = true;
    prepared.verified = false;
    try {
      // Call the picker before the first await so a click still provides activation.
      const handle = await picker();
      const writer = await handle.createWritable();
      try {
        await writer.write(prepared.safetyFile);
        await writer.close();
      } catch (error) {
        await writer.abort().catch(() => undefined);
        throw error;
      }
      if (!(await sameBytes(prepared.safetyFile, await handle.getFile())))
        throw new Error('safety-readback-mismatch');
      prepared.verified = true;
    } finally {
      prepared.writing = false;
    }
  }

  async replace(plan: Plan): Promise<Outcome> {
    const prepared = this.prepared(plan);
    const { intent } = prepared;
    const attempt = crypto.randomUUID();
    const claim = await this.db.run(
      replacementStores,
      'readwrite',
      async (tx) => {
        const stored = await this.readReceipt(tx, intent.id);
        if (stored) {
          if (stored.inputHash !== intent.inputHash)
            throw new Error('operation-id-reused');
          return stored.verified ? 'committed' : 'unknown';
        }
        const binding = await this.readBinding(tx, intent.id);
        if (binding && binding.inputHash !== intent.inputHash)
          throw new Error('operation-id-reused');
        const { control, stamp } = await readState(tx);
        if (control.pending) {
          if (control.pending.id !== intent.id)
            throw new Error('restore-pending');
          if (control.pending.inputHash !== intent.inputHash)
            throw new Error('operation-id-reused');
          return 'unknown';
        }
        if (!prepared.verified) throw new Error('safety-file-not-verified');
        await requireIdle(tx, control);
        if (!same(stamp, intent.source)) throw new Error('stale-snapshot');
        await meta(tx).put({
          id: 'h2c2-operation-' + intent.id,
          inputHash: intent.inputHash,
          outcome: 'pending',
        });
        await meta(tx).put({ ...control, pending: { ...intent, attempt } });
        return 'claimed';
      },
    );
    if (claim !== 'claimed') return claim;
    try {
      this.fault?.('after-claim');
    } catch {
      return 'unknown';
    }
    try {
      await this.db.run(replacementStores, 'readwrite', async (tx) => {
        const { control, stamp } = await readState(tx);
        if (control.pending?.attempt !== attempt || !same(stamp, intent.source))
          throw new Error('stale-claim');
        await requireIdle(tx, control);
        const workspace = await replaceWorkspaceRecords(tx, prepared.backup);
        const committed = {
          generation: workspace.generation,
          revision: this.nextRevision(control),
        };
        this.fault?.('before-receipt');
        await meta(tx).add({
          id: 'h2c2-receipt-' + intent.id,
          inputHash: intent.inputHash,
          targetHash: intent.targetHash,
          committed,
          verified: false,
        });
        await meta(tx).put({ ...control, revision: committed.revision });
      });
    } catch {
      return this.checkStatus(intent.id, attempt);
    }
    try {
      this.fault?.('after-commit');
    } catch {
      return 'unknown';
    }
    return this.reconcile(intent.id);
  }

  async reconcile(id: string): Promise<Outcome> {
    if (!uuid.test(id)) throw new Error('invalid-operation-id');
    return this.checkStatus(id);
  }

  private async checkStatus(id: string, attempt?: string): Promise<Outcome> {
    try {
      const result = await this.db.run(
        replacementStores,
        'readwrite',
        async (tx) => {
          const receipt = await this.readReceipt(tx, id);
          if (receipt) return receipt.verified ? 'committed' : receipt;
          const { control, stamp } = await readState(tx);
          if (control.pending?.id !== id) {
            const binding = await this.readBinding(tx, id);
            return binding?.outcome ?? 'missing';
          }
          if (attempt && control.pending.attempt !== attempt) return 'unknown';
          if (!same(stamp, control.pending.source)) return 'unknown';
          await meta(tx).put({
            id: 'h2c2-operation-' + id,
            inputHash: control.pending.inputHash,
            outcome: 'aborted',
          });
          await meta(tx).put({ ...control, pending: null });
          return 'aborted';
        },
      );
      if (typeof result === 'string')
        return result === 'pending' ? 'unknown' : result;
      this.fault?.('verify');
      const decoded = await decodeBackupFile(
        await this.repository.exportBackup(at),
      );
      if (
        !decoded.ok ||
        (await contentHash(decoded.backup)) !== result.targetHash
      )
        return 'unknown';
      const verified = await this.db.run(
        replacementStores,
        'readwrite',
        async (tx) => {
          const { control, stamp } = await readState(tx);
          const receipt = await this.readReceipt(tx, id);
          if (receipt?.verified) return 'already-verified';
          if (
            !receipt ||
            control.pending?.id !== id ||
            !same(stamp, receipt.committed)
          )
            return 'unknown';
          await requireIdle(tx, control);
          if (await tx.objectStore('cycle').count()) return 'unknown';
          await meta(tx).put({ ...receipt, verified: true });
          await meta(tx).put({ ...control, pending: null });
          return 'verified';
        },
      );
      if (verified === 'verified')
        this.channel?.postMessage(result.committed.generation);
      return verified === 'unknown' ? 'unknown' : 'committed';
    } catch {
      return 'unknown';
    }
  }

  private async readReceipt<M extends Mode>(
    tx: Tx<M>,
    id: string,
  ): Promise<Receipt | undefined> {
    const row = await meta(tx).get('h2c2-receipt-' + id);
    if (row && !('committed' in row)) throw new Error('invalid-receipt');
    return row;
  }

  private async readBinding<M extends Mode>(
    tx: Tx<M>,
    id: string,
  ): Promise<Binding | undefined> {
    const row = await meta(tx).get('h2c2-operation-' + id);
    if (row && !('outcome' in row))
      throw new Error('invalid-operation-binding');
    return row;
  }
}
