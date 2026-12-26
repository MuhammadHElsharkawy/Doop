import { unwrap, type IDBPDatabase } from 'idb';
import {
  addCalendarDays,
  toLocalDate,
  toIsoInstant,
} from '../../src/app/core/clock/local-date';
import {
  WorkspaceDatabase,
  type Store,
  type WorkspaceSchema,
  type WorkspaceWriteTransaction,
} from '../../src/app/core/database/workspace-database';
import { recordValidators } from '../../src/app/core/persistence/record-validation';
import {
  WorkspaceRepository,
  replacementStores,
} from '../../src/app/core/persistence/workspace.repository';
import {
  TaskDraftRepository,
  newTaskDraftIdentity,
} from '../../src/app/core/persistence/task-title-drafts';
import type { Task } from '../../src/app/core/domain/workspace-records';
import { defaultFocusSettings } from '../../src/app/features/focus/domain/focus-settings';
import {
  transitionTimer,
  type TimerCommand,
  type TimerInput,
} from '../../src/app/features/focus/domain/focus-timer';
import {
  CutoverProbe,
  inspect,
  openExisting,
  requireFixtureOrigin,
} from './browser-entry';
import { read } from './v6-compatibility';
import { PreparedCutover } from './prepared-cutover';
import { baseCollections } from '../portable-v3/codec';
import { mixedWorkspace } from '../portable-v3/fixture';
import { backupFixture } from '../protected-replace/fixtures';

const controlKey = 'focus-handoff:v1';
const receiptKey = (session: string) => 'focus-handoff:receipt:' + session;
const started = Date.parse('2026-03-07T23:58:00Z');
const owner = crypto.randomUUID();
const stores = [
  'activeSession',
  'cycle',
  'sessions',
  'metadata',
  'settings',
  'tasks',
] as const;

interface Pending {
  session: string;
  timing: string;
  input: TimerInput;
}

interface Handoff {
  id: typeof controlKey;
  generation: number;
  knownCohort: boolean;
  owner: string | null;
  request: string | null;
  sealedRevision: number | null;
  pending: Pending | null;
  unconfirmed: string | null;
  clients?: Client[];
  lease?: { coordinator: string; expiresAt: number };
}

interface Client {
  id: string;
  protocol: 'focus-handoff/1';
  acknowledgement: string | null;
  retired: boolean;
}

const preparedMode = location.pathname === '/__prepared';
const participationMode =
  preparedMode || location.pathname === '/__focus-participation';
const object = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);
const id = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0;
const counter = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
const optionalId = (value: unknown) => value === null || id(value);

function control(value: unknown): value is Handoff {
  if (
    !object(value) ||
    value['id'] !== controlKey ||
    !counter(value['generation']) ||
    typeof value['knownCohort'] !== 'boolean' ||
    !optionalId(value['owner']) ||
    !optionalId(value['request']) ||
    !optionalId(value['unconfirmed']) ||
    (value['sealedRevision'] !== null && !counter(value['sealedRevision']))
  )
    return false;
  const lease = value['lease'];
  if (
    lease !== undefined &&
    (!object(lease) ||
      !id(lease['coordinator']) ||
      !counter(lease['expiresAt']) ||
      !id(value['request']))
  )
    return false;
  const clients = value['clients'];
  if (clients !== undefined) {
    if (
      !Array.isArray(clients) ||
      clients.length > 32 ||
      !clients.every(
        (client: unknown) =>
          object(client) &&
          id(client['id']) &&
          client['protocol'] === 'focus-handoff/1' &&
          typeof client['retired'] === 'boolean' &&
          (client['acknowledgement'] === null ||
            (id(value['request']) &&
              client['acknowledgement'] === value['request'])),
      ) ||
      new Set(clients.map((client: Client) => client.id)).size !==
        clients.length
    )
      return false;
    if (
      value['owner'] !== null &&
      !clients.some(
        (client: Client) =>
          client.id === value['owner'] &&
          !client.retired &&
          client.acknowledgement === null,
      )
    )
      return false;
  }
  if (
    (value['pending'] !== null || value['unconfirmed'] !== null) &&
    !id(value['owner'])
  )
    return false;
  if (
    value['sealedRevision'] !== null &&
    (!id(value['request']) || value['owner'] !== null)
  )
    return false;
  const pending = value['pending'];
  if (pending === null) return true;
  if (
    value['unconfirmed'] !== null ||
    !object(pending) ||
    !id(pending['session']) ||
    !id(pending['timing'])
  )
    return false;
  const input = pending['input'];
  return (
    object(input) &&
    counter(input['wall']) &&
    counter(input['elapsedMs']) &&
    id(input['revision']) &&
    input['observedCompletion'] === true &&
    object(input['zone']) &&
    input['zone']['timeZone'] === 'UTC' &&
    input['zone']['offsetMinutes'] === 0
  );
}

function receipt(value: unknown) {
  return object(value) &&
    recordValidators.sessions(value['history']) &&
    value['history'].type === 'timer' &&
    value['history'].status === 'completed' &&
    value['id'] === receiptKey(value['history'].id) &&
    counter(value['generation']) &&
    recordValidators.cycle(value['cycle']) &&
    id(value['cycle'].revision) &&
    id(value['owner'])
    ? {
        history: value['history'],
        cycle: value['cycle'],
        generation: value['generation'],
        owner: value['owner'],
      }
    : undefined;
}

async function authority(tx: IDBTransaction) {
  const metadata = tx.objectStore('metadata');
  const [workspace, state] = await Promise.all([
    read(metadata.get('workspace')),
    read(metadata.get(controlKey)),
  ]);
  if (
    !recordValidators.metadata(workspace) ||
    !control(state) ||
    (state.clients !== undefined) !== participationMode ||
    state.generation !== workspace.generation
  )
    throw new Error('Unknown handoff authority');
  return { workspace, state, metadata };
}

async function idle(tx: IDBTransaction) {
  const [active, cycles, settings] = await Promise.all([
    read(tx.objectStore('activeSession').count()),
    read(tx.objectStore('cycle').getAll(undefined, 2)),
    preparedMode ? read(tx.objectStore('settings').get('settings')) : undefined,
  ]);
  return (
    active === 0 &&
    cycles.length <= 1 &&
    cycles.every(
      (row) =>
        recordValidators.cycle(row) &&
        (row.pendingBreak === null ||
          (preparedMode &&
            recordValidators.settings(settings) &&
            settings.breakTransition === 'manual')),
    )
  );
}

async function proof(tx: IDBTransaction, request: string) {
  const { state, workspace } = await authority(tx);
  if (
    !state.knownCohort ||
    (participationMode &&
      (!state.clients?.length ||
        state.clients.some(
          (client) => !client.retired && client.acknowledgement !== request,
        ))) ||
    state.request !== request ||
    state.owner ||
    state.sealedRevision !== workspace.revision ||
    !(await idle(tx))
  )
    throw new Error('Focus handoff is not verified idle');
}

function participating(state: Handoff) {
  const client = state.clients?.find((client) => client.id === owner);
  if (
    participationMode &&
    (!client || client.retired || client.acknowledgement !== null)
  )
    throw new Error('Client is not an eligible participant');
}

type Fault = 'none' | 'abort' | 'lost' | 'hold';
let completionStaged = false;
type FocusCommand = Extract<
  TimerCommand['type'],
  | 'start'
  | 'start-stopwatch'
  | 'checkpoint'
  | 'pause'
  | 'resume'
  | 'start-break'
  | 'skip-break'
>;

// All participating timer commands pass through the real repository and v5
// generation fence. The handoff checks and receipt writes share its transaction.
class ParticipantDatabase extends WorkspaceDatabase {
  constructor(
    private readonly handle: IDBPDatabase<WorkspaceSchema>,
    private readonly guard?: (
      tx: IDBTransaction,
    ) => Promise<(result: unknown) => Promise<void>>,
    admission?: ConstructorParameters<typeof WorkspaceDatabase>[4],
  ) {
    super('doop-workspace', undefined, undefined, undefined, admission);
  }

  override async open() {
    return this.handle;
  }

  override write<Result>(
    names: readonly Store[],
    operation: (tx: WorkspaceWriteTransaction) => Promise<Result>,
    operationKey?: string,
    expected?: number,
  ) {
    return super.write(
      names,
      async (tx) => {
        const finish = await this.guard?.(unwrap(tx));
        const result = await operation(tx);
        await finish?.(result);
        return result;
      },
      operationKey,
      expected,
    );
  }
}

async function v5<T>(
  action: (db: IDBPDatabase<WorkspaceSchema>) => Promise<T>,
) {
  const db = await openExisting();
  try {
    if (db.version !== 5) throw new Error('Expected a disposable v5 workspace');
    return await action(db);
  } finally {
    db.close();
  }
}

function change<T>(apply: (tx: IDBTransaction) => Promise<T>) {
  return v5((db) =>
    new ParticipantDatabase(db).write(stores, (tx) => apply(unwrap(tx))),
  );
}

function view<T>(readState: (tx: IDBTransaction) => Promise<T>) {
  return v5((db) =>
    new ParticipantDatabase(db).run(stores, 'readonly', (tx) =>
      readState(unwrap(tx)),
    ),
  );
}

function sample(revision: string, elapsedMs = 0): TimerInput {
  return {
    revision,
    elapsedMs,
    wall: started + elapsedMs,
    observedCompletion: true,
    zone: { timeZone: 'UTC', offsetMinutes: 0 },
  };
}

function command(type: FocusCommand, session: string, fault: Fault = 'none') {
  return v5(async (db) => {
    let input = sample(crypto.randomUUID());
    const adapter = new ParticipantDatabase(db, async (tx) => {
      const { state, metadata } = await authority(tx);
      participating(state);
      const starting = type === 'start' || type === 'start-stopwatch';
      if (
        !state.knownCohort ||
        state.sealedRevision !== null ||
        (starting
          ? state.owner !== null || state.request !== null
          : state.owner !== owner) ||
        state.unconfirmed !== null ||
        (state.pending !== null && type !== 'checkpoint')
      )
        throw new Error('Focus command refused by handoff');
      if (type === 'start-break' && state.request)
        throw new Error('Focus command refused by handoff');
      if (type === 'checkpoint') {
        const pending = state.pending;
        const active = await read(
          tx.objectStore('activeSession').get('active'),
        );
        if (
          !pending ||
          pending.session !== session ||
          !recordValidators.activeSession(active) ||
          active.sessionId !== session ||
          active.timing?.revision !== pending.timing ||
          (await read(tx.objectStore('sessions').getKey(session))) !== undefined
        )
          throw new Error('Completion evidence missing or already applied');
        input = pending.input;
      }
      return async (result) => {
        if (!object(result) || result['result'] !== 'committed')
          throw new Error('Focus command did not commit');
        if (starting) await read(metadata.put({ ...state, owner }));
        if (type !== 'checkpoint') return;
        const history = await read(tx.objectStore('sessions').get(session));
        const cycle = await read(tx.objectStore('cycle').get('cycle'));
        const record = {
          id: receiptKey(session),
          history,
          cycle,
          generation: state.generation,
          owner,
        };
        if (!receipt(record))
          throw new Error('No verified completion to record');
        await read(metadata.add(record));
        await read(
          metadata.put({ ...state, pending: null, unconfirmed: session }),
        );
        if (fault === 'abort')
          throw new DOMException(
            'Injected completion failure',
            'QuotaExceededError',
          );
        if (fault === 'hold') {
          // A disposable crash test stops the browser with the writes staged
          // and the native transaction still open.
          completionStaged = true;
          await new Promise<void>(() => {
            const keepAlive = () => {
              metadata.get(controlKey).onsuccess = keepAlive;
            };
            keepAlive();
          });
        }
      };
    });
    const repository = new WorkspaceRepository(adapter);
    const expected = await repository.focusSnapshot();
    const result = await repository.updateFocus(
      expected,
      (state, task) =>
        transitionTimer(state.active, { type, sessionId: session }, input, {
          ...state,
          task,
        }),
      type,
      type === 'start' || type === 'start-stopwatch'
        ? 'handoff-task'
        : undefined,
    );
    if (fault === 'lost')
      throw new Error('Injected lost completion acknowledgement');
    return result.result;
  });
}

async function reconcile(tx: IDBTransaction, session: string) {
  const { state, metadata } = await authority(tx);
  const result = receipt(await read(metadata.get(receiptKey(session))));
  if (!result || result.generation !== state.generation)
    throw new Error('No verified completion receipt');
  const history = await read(tx.objectStore('sessions').get(session));
  if (
    !recordValidators.sessions(history) ||
    JSON.stringify(history) !== JSON.stringify(result.history)
  )
    throw new Error('Completion history differs from receipt');
  if (state.unconfirmed === session) {
    const cycle = await read(tx.objectStore('cycle').get('cycle'));
    if (JSON.stringify(cycle) !== JSON.stringify(result.cycle))
      throw new Error('Unacknowledged cycle differs from receipt');
  }
  return { state, metadata, result };
}

requireFixtureOrigin(
  preparedMode
    ? '/__prepared'
    : participationMode
      ? '/__focus-participation'
      : '/__focus-handoff',
);
let candidate = new CutoverProbe(
  undefined,
  (value) => control(value) || !!receipt(value),
);

let preparedConnection: IDBPDatabase<WorkspaceSchema> | undefined;
let ordinaryPending = 0;
let deletedTask: Task | undefined;
let draft: ReturnType<typeof newTaskDraftIdentity> | undefined;
let queuedNextTask = '';
const status = (text: string) => {
  const output = document.querySelector('#admission-status');
  if (output) output.textContent = text;
};
let ordinaryStaged = false;
let releaseOrdinary = false;
const notices = preparedMode
  ? new BroadcastChannel('doop-prepared-v5')
  : undefined;
if (notices)
  notices.onmessage = () => {
    document.documentElement.dataset['peerNotice'] = 'true';
  };
addEventListener('pagehide', () => {
  notices?.close();
  preparedConnection?.close();
});

const handoff = {
  get completionStaged() {
    return completionStaged;
  },
  async enroll(knownCohort: boolean) {
    await change(async (tx) => {
      const metadata = tx.objectStore('metadata');
      const workspace = await read(metadata.get('workspace'));
      if (!recordValidators.metadata(workspace) || !(await idle(tx)))
        throw new Error('Cannot enroll workspace');
      const state: Handoff = {
        id: controlKey,
        generation: workspace.generation,
        knownCohort,
        owner: null,
        request: null,
        sealedRevision: null,
        pending: null,
        unconfirmed: null,
        ...(participationMode ? { clients: [] } : {}),
      };
      await read(metadata.add(state));
      await read(
        tx
          .objectStore('settings')
          .put({ ...defaultFocusSettings, breakTransition: 'manual' }),
      );
      await read(
        tx.objectStore('tasks').add({
          ...backupFixture().tasks[0],
          id: 'handoff-task',
          deletedAt: null,
        }),
      );
    });
  },
  register() {
    return change(async (tx) => {
      const { state, metadata } = await authority(tx);
      if (
        !participationMode ||
        !state.clients ||
        state.request ||
        state.clients.length >= 32 ||
        state.clients.some((client) => client.id === owner)
      )
        throw new Error('Participation registration closed');
      const client: Client = {
        id: owner,
        protocol: 'focus-handoff/1',
        acknowledgement: null,
        retired: false,
      };
      await read(
        metadata.put({ ...state, clients: [...state.clients, client] }),
      );
      return owner;
    });
  },
  corruptTimingForTest() {
    return change(async (tx) => {
      const activeStore = tx.objectStore('activeSession');
      const active = await read(activeStore.get('active'));
      if (!recordValidators.activeSession(active))
        throw new Error('Expected active fixture');
      await read(activeStore.put({ ...active, resumedAt: 'uncertain' }));
    });
  },
  command,
  latch(session: string) {
    return change(async (tx) => {
      const { state, metadata } = await authority(tx);
      participating(state);
      const active = await read(tx.objectStore('activeSession').get('active'));
      if (
        state.owner !== owner ||
        state.pending ||
        state.unconfirmed ||
        state.sealedRevision !== null ||
        !recordValidators.activeSession(active) ||
        active.sessionId !== session ||
        active.status !== 'running' ||
        active.type !== 'timer' ||
        !active.timing ||
        active.plannedDurationMs === null
      )
        throw new Error('No verified running completion to latch');
      // These are deterministic synthetic clock samples. The protocol carries
      // the evidence given by an owner and never infers elapsed time on recovery.
      const input = sample(crypto.randomUUID(), active.plannedDurationMs);
      await read(
        metadata.put({
          ...state,
          pending: { session, timing: active.timing.revision, input },
        }),
      );
    });
  },
  request(request: string) {
    if (preparedMode) throw new Error('Use the prepared admission request');
    return change(async (tx) => {
      const { state, workspace, metadata } = await authority(tx);
      participating(state);
      if (!id(request) || state.request)
        throw new Error('Handoff already requested');
      const seal =
        !participationMode &&
        state.knownCohort &&
        !state.owner &&
        (await idle(tx));
      await read(
        metadata.put({
          ...state,
          request,
          sealedRevision: seal ? workspace.revision + 1 : null,
        }),
      );
    });
  },
  receive(session: string) {
    return view(async (tx) => (await reconcile(tx, session)).result);
  },
  confirm(session: string) {
    return change(async (tx) => {
      const { state, metadata, result } = await reconcile(tx, session);
      participating(state);
      if (
        state.owner !== owner ||
        result.owner !== owner ||
        state.unconfirmed !== session
      )
        throw new Error('Completion acknowledgement requires original owner');
      await read(metadata.put({ ...state, unconfirmed: null }));
    });
  },
  recoverCommitted(session: string, request: string, abandonedOwner: string) {
    return change(async (tx) => {
      const { state, metadata, result } = await reconcile(tx, session);
      const entrant = state.clients?.find((client) => client.id === owner);
      if (
        !participationMode ||
        !state.clients ||
        !state.knownCohort ||
        !id(request) ||
        state.request !== request ||
        (preparedMode &&
          (!state.lease || state.lease.expiresAt <= Date.now())) ||
        state.sealedRevision !== null ||
        owner === abandonedOwner ||
        state.owner !== abandonedOwner ||
        result.owner !== abandonedOwner ||
        state.pending !== null ||
        state.unconfirmed !== session ||
        (entrant
          ? entrant.retired || entrant.acknowledgement !== null
          : state.clients.length >= 32) ||
        (await read(tx.objectStore('activeSession').count())) !== 0
      )
        throw new Error(
          'Abandoned operation is not recoverable from a committed receipt',
        );
      const clients = state.clients.map((client) =>
        client.id === abandonedOwner ? { ...client, retired: true } : client,
      );
      if (!entrant)
        clients.push({
          id: owner,
          protocol: 'focus-handoff/1',
          acknowledgement: null,
          retired: false,
        });
      await read(metadata.put({ ...state, owner, unconfirmed: null, clients }));
      return result;
    });
  },
  acknowledge(expected?: string) {
    if (preparedMode && ordinaryPending)
      throw new Error('Prepared write is still in flight');
    if (preparedMode && queuedNextTask)
      throw new Error('Queued next task must be reviewed before preparation');
    return change(async (tx) => {
      const { state, workspace, metadata } = await authority(tx);
      participating(state);
      if (participationMode && state.clients) {
        if (
          preparedMode &&
          (!state.lease ||
            state.lease.expiresAt <= Date.now() ||
            state.request !== expected)
        )
          throw new Error('Stale admission acknowledgement');
        if (!state.knownCohort || !state.request)
          throw new Error('No trusted handoff request');
        const relinquishing = state.owner === owner;
        if (
          relinquishing &&
          (state.pending !== null ||
            state.unconfirmed !== null ||
            !(await idle(tx)))
        )
          throw new Error('Owner cannot acknowledge idle');
        const clients = state.clients.map((client) =>
          client.id === owner
            ? { ...client, acknowledgement: state.request }
            : client,
        );
        const remainingOwner = relinquishing ? null : state.owner;
        const seal =
          !remainingOwner &&
          clients.every(
            (client) =>
              client.retired || client.acknowledgement === state.request,
          ) &&
          (await idle(tx));
        await read(
          metadata.put({
            ...state,
            clients,
            owner: remainingOwner,
            sealedRevision: seal ? workspace.revision + 1 : null,
          }),
        );
        return;
      }
      if (
        !state.knownCohort ||
        !state.request ||
        state.owner !== owner ||
        state.pending !== null ||
        state.unconfirmed !== null ||
        !(await idle(tx))
      )
        throw new Error('Owner cannot acknowledge idle');
      await read(
        metadata.put({
          ...state,
          owner: null,
          sealedRevision: workspace.revision + 1,
        }),
      );
    });
  },
  async prepare(request: string, failRead = false) {
    if (preparedMode) throw new Error('Use candidate admission verification');
    if (
      ['opening', 'blocked', 'staged', 'committed-unverified'].includes(
        candidate.phase,
      )
    )
      throw new Error('Cutover attempt already pending');
    candidate = new CutoverProbe(
      async (tx) => {
        if (failRead)
          throw new DOMException(
            'Injected handoff read failure',
            'UnknownError',
          );
        await proof(tx, request);
      },
      (value) => control(value) || !!receipt(value),
    );
    window.doopCutover = candidate;
    return candidate.prepare();
  },
  advanceGenerationForTest() {
    return change(async (tx) => {
      const { workspace, metadata } = await authority(tx);
      await read(
        metadata.put({ ...workspace, generation: workspace.generation + 1 }),
      );
    });
  },
  state() {
    return view(async (tx) => {
      const { workspace, state } = await authority(tx);
      const [active, cycle, history] = await Promise.all([
        read(tx.objectStore('activeSession').getAll()),
        read(tx.objectStore('cycle').getAll()),
        read(tx.objectStore('sessions').getAll()),
      ]);
      return { workspace, state, active, cycle, history };
    });
  },
};

async function preparedHandle() {
  if (preparedConnection) return preparedConnection;
  const db = await openExisting();
  if (db.version !== 5) {
    db.close();
    throw new Error('Expected disposable v5');
  }
  preparedConnection = db;
  unwrap(db).onversionchange = () => {
    db.close();
    if (preparedConnection === db) preparedConnection = undefined;
  };
  return db;
}

const preparedCandidate = new PreparedCutover(async (tx, request) => {
  await proof(tx, request);
  const { state, workspace } = await authority(tx);
  if (!state.lease || state.lease.expiresAt <= Date.now())
    throw new Error('Admission lease expired');
  return {
    workspace,
    expiresAt: state.lease.expiresAt,
    controlKey,
    accepts: (value) => control(value) || !!receipt(value),
  };
});

async function cancelV5(request: string) {
  await change(async (tx) => {
    const metadata = tx.objectStore('metadata');
    const state = await read(metadata.get(controlKey));
    const workspace = await read(metadata.get('workspace'));
    if (
      !control(state) ||
      !recordValidators.metadata(workspace) ||
      state.request !== request ||
      !state.lease ||
      (state.lease.coordinator !== owner &&
        Date.now() < state.lease.expiresAt &&
        !state.clients?.some(
          (client) =>
            client.id === owner &&
            !client.retired &&
            client.acknowledgement === null,
        )) ||
      (state.generation !== workspace.generation &&
        (state.owner ||
          state.pending ||
          state.unconfirmed ||
          !(await idle(tx))))
    )
      throw new Error('Stale cancellation or unsafe generation');
    const { lease, ...rest } = state;
    // A cancellation drops only the admission proposal, never Focus evidence.
    const clients =
      Date.now() >= lease.expiresAt
        ? state.clients?.filter((client) => client.id === state.owner)
        : state.clients;
    await read(
      metadata.put({
        ...rest,
        generation: workspace.generation,
        request: null,
        sealedRevision: null,
        clients: clients?.map((client) => ({
          ...client,
          acknowledgement: null,
        })),
      }),
    );
  });
  notices?.postMessage(request);
}

async function ordinary<Result>(
  action: (
    repositories: WorkspaceRepository,
    adapter: WorkspaceDatabase,
  ) => Promise<Result>,
) {
  ordinaryPending++;
  try {
    const adapter = new ParticipantDatabase(
      await preparedHandle(),
      undefined,
      async (tx) => {
        const { state } = await authority(unwrap(tx));
        participating(state);
        if (state.request) throw new Error('Ordinary admission is closed');
        return async () => {
          const metadata = tx.objectStore('metadata');
          const workspace = await metadata.get('workspace');
          if (
            !recordValidators.metadata(workspace) ||
            workspace.generation === state.generation
          )
            return;
          if (state.owner || state.pending || state.unconfirmed)
            throw new Error('Resolve prepared Focus ownership before a reset');
          await read(
            unwrap(metadata).put({
              ...state,
              generation: workspace.generation,
            }),
          );
        };
      },
    );
    return await action(new WorkspaceRepository(adapter), adapter);
  } finally {
    ordinaryPending--;
  }
}

type ApplicationCommand =
  | 'create-task'
  | 'complete-task'
  | 'archive-habit'
  | 'correct-habit'
  | 'edit-history'
  | 'snapshot'
  | 'autosave'
  | 'draft'
  | 'discard-draft'
  | 'seed-habit'
  | 'complete-habit'
  | 'edit-habit'
  | 'settings'
  | 'preferences'
  | 'startup-preferences'
  | 'delete-task'
  | 'undo-task'
  | 'clear'
  | 'replace'
  | 'raw';

const prepared = {
  taskTitle() {
    return view(async (tx) => {
      const task = await read(tx.objectStore('tasks').get('handoff-task'));
      if (!recordValidators.tasks(task))
        throw new Error('Expected fixture task');
      return task.title;
    });
  },
  application(
    command: ApplicationCommand,
    expected?: number,
    title = 'Saved title',
    expectedTitle?: string,
  ) {
    return ordinary(async (repository, adapter) => {
      const now = toIsoInstant(new Date());
      const today = toLocalDate(new Date());
      const generation =
        expected ?? (await repository.readMetadata()).generation;
      const taskId = 'handoff-task';
      const tasks = repository.tasks;
      switch (command) {
        case 'create-task':
          return tasks.add(
            {
              ...backupFixture().tasks[0],
              id: crypto.randomUUID(),
              title,
              deletedAt: null,
            },
            generation,
          );
        case 'complete-task':
          return tasks.update(
            taskId,
            (task) => ({
              ...task,
              status: 'completed',
              completedAt: now,
              updatedAt: now,
            }),
            'complete',
            generation,
          );
        case 'edit-history': {
          const [session] = (await repository.sessions.historySnapshot()).rows;
          if (!session) throw new Error('Expected fixture Focus history');
          return repository.sessions.editHistory(session, generation, {
            taskId: null,
          });
        }
        case 'snapshot':
          return repository.snapshot(now);
        case 'autosave':
          return tasks.update(
            taskId,
            (task) =>
              expectedTitle !== undefined && task.title !== expectedTitle
                ? undefined
                : { ...task, title, updatedAt: now },
            'edit',
            generation,
          );
        case 'draft': {
          const task = await tasks.get(taskId);
          if (!task) throw new Error('Expected fixture task');
          draft ??= newTaskDraftIdentity(task, generation);
          return new TaskDraftRepository(adapter).checkpoint(
            draft,
            false,
            task.title,
            { id: crypto.randomUUID(), text: title },
          );
        }
        case 'discard-draft': {
          if (!draft) throw new Error('Expected draft');
          const drafts = new TaskDraftRepository(adapter);
          return drafts.discard(draft);
        }
        case 'seed-habit':
          return repository.habits.createWithSchedule(
            {
              id: 'guard-habit',
              name: 'Guard habit',
              description: null,
              startDate: today,
              createdAt: now,
              updatedAt: now,
              deletedAt: null,
              deletedLocalDate: null,
              status: 'active',
              archivedAt: null,
              archivePeriods: [],
            },
            {
              id: 'guard-schedule',
              habitId: 'guard-habit',
              weekdays: [0, 1, 2, 3, 4, 5, 6],
              effectiveFrom: today,
              effectiveTo: null,
              createdAt: now,
            },
            generation,
          );
        case 'archive-habit':
        case 'correct-habit':
        case 'complete-habit':
        case 'edit-habit': {
          const [habit] = (await repository.habits.list())
            .filter((row) => row.status === 'active')
            .sort(
              (a, b) =>
                Number(b.id === 'guard-habit') - Number(a.id === 'guard-habit'),
            );
          if (!habit) throw new Error('Expected fixture habit');
          if (command === 'archive-habit')
            return repository.habits.setArchived(
              habit.id,
              true,
              today,
              now,
              generation,
              habit.updatedAt,
            );
          if (command === 'correct-habit')
            return repository.completions.setOccurrence(
              habit.id,
              addCalendarDays(today, -1),
              { complete: true, id: crypto.randomUUID(), now },
              generation,
            );
          if (command === 'complete-habit')
            return repository.completions.setOccurrence(
              habit.id,
              today,
              { complete: true, id: crypto.randomUUID(), now },
              generation,
            );
          return repository.habits.editWithSchedule(
            habit,
            { ...habit, name: 'Revised habit' },
            [0, 1, 2, 3, 4, 5, 6],
            crypto.randomUUID(),
            today,
            now,
            generation,
          );
        }
        case 'settings':
          return repository.updateFocusSettings(
            (current) => ({
              ...current!,
              focusSessionsBeforeLongBreak: 3,
              weekStartsOn: 6,
            }),
            generation,
          );
        case 'preferences':
          return repository.writePreferences(
            (current) => ({ ...current, appearance: 'dark' }),
            generation,
          );
        case 'startup-preferences':
          return repository.initializePreferences(
            {
              ...(await repository.readMetadata()).preferences!,
              appearance: 'dark',
            },
            generation,
          );
        case 'delete-task':
          deletedTask = await tasks.deleteForUndo(taskId, now, generation);
          return deletedTask;
        case 'undo-task':
          if (!deletedTask) throw new Error('Expected deletion witness');
          return tasks.undoDelete(deletedTask, now, generation);
        case 'clear':
          return repository.clearWorkspace({ id: title, generation });
        case 'replace':
          return repository.replaceWorkspace(null);
        case 'raw':
          return adapter.run(['tasks'], 'readwrite', async (tx) => {
            await tx.objectStore('tasks').clear();
          });
      }
    });
  },
  reviewOwner(request: string) {
    return view(async (tx) => {
      const { state } = await authority(tx);
      if (
        state.request !== request ||
        !state.lease ||
        state.lease.expiresAt <= Date.now()
      )
        throw new Error('Stale Focus review');
      if (state.unconfirmed)
        return {
          disposition: 'committed-receipt' as const,
          owner: state.owner,
          session: state.unconfirmed,
          receipt: (await reconcile(tx, state.unconfirmed)).result,
        };
      if (state.owner || state.pending || !(await idle(tx))) {
        status(
          'Focus requires review. The saved session remains in this workspace. Cancel preparation to return to version 5.',
        );
        return { disposition: 'review-required' as const, owner: state.owner };
      }
      return { disposition: 'idle' as const };
    });
  },
  get phase() {
    return preparedCandidate.phase;
  },
  v5Image() {
    return v5((db) =>
      inspect(
        unwrap(db.transaction([...replacementStores], 'readonly')),
        false,
        (value) => control(value) || !!receipt(value),
        8192,
      ),
    );
  },
  get exclusiveMs() {
    return preparedCandidate.exclusiveMs;
  },
  get ordinaryStaged() {
    return ordinaryStaged;
  },
  get queuedNextTask() {
    return queuedNextTask;
  },
  queueForTest(task: string) {
    queuedNextTask = task;
  },
  async attach() {
    const id = await handoff.register();
    await preparedHandle();
    return id;
  },
  async request(request: string, leaseMs = 90_000) {
    status('Preparing workspace. Waiting for writes to settle.');
    await change(async (tx) => {
      const { state, metadata } = await authority(tx);
      participating(state);
      if (
        state.request ||
        !id(request) ||
        !Number.isSafeInteger(leaseMs) ||
        leaseMs < 100 ||
        leaseMs > 120_000
      )
        throw new Error('Admission request refused');
      await read(
        metadata.put({
          ...state,
          request,
          lease: { coordinator: owner, expiresAt: Date.now() + leaseMs },
        }),
      );
    });
    notices?.postMessage(request);
    status(
      'Admission closed. Review Focus and prepare each participating tab.',
    );
  },
  async acknowledge(request: string) {
    await handoff.acknowledge(request);
    preparedConnection?.close();
    preparedConnection = undefined;
    notices?.postMessage(request);
    status('Prepared. This tab released its workspace connection.');
  },
  async decline(request: string) {
    await cancelV5(request);
    status('Preparation cancelled. Version 5 remains available.');
  },
  releaseOrdinary() {
    releaseOrdinary = true;
  },
  async writeTitle(title: string, hold = false) {
    if (ordinaryPending) throw new Error('Prepared write is already in flight');
    releaseOrdinary = false;
    try {
      await ordinary((_repository, adapter) =>
        adapter.write(stores, async (tx) => {
          const tasks = tx.objectStore('tasks');
          const row = await tasks.get('handoff-task');
          if (!recordValidators.tasks(row))
            throw new Error('Expected fixture task');
          await tasks.put({ ...row, title });
          if (hold) {
            ordinaryStaged = true;
            const end = performance.now() + 15_000;
            while (!releaseOrdinary && performance.now() < end)
              await tx.objectStore('metadata').get(controlKey);
            if (!releaseOrdinary) throw new Error('Ordinary hold expired');
          }
        }),
      );
    } finally {
      ordinaryStaged = false;
    }
  },
  seedScale(count: number) {
    return change(async (tx) => {
      const { state } = await authority(tx);
      participating(state);
      if (
        state.request ||
        !Number.isSafeInteger(count) ||
        count < 1 ||
        count > 6000
      )
        throw new Error('Invalid scale fixture request');
      const tasks = tx.objectStore('tasks');
      const original = await read(tasks.get('handoff-task'));
      if (!recordValidators.tasks(original))
        throw new Error('Expected fixture task');
      let last: IDBRequest | undefined;
      for (let i = 0; i < count; i++) {
        last = tasks.add({
          ...original,
          id: 'scale-' + i,
          title: 'Task ' + i + ' ' + 'x'.repeat(2100),
        });
        if ((i + 1) % 128 === 0) await read(last);
      }
      if (last) await read(last);
    });
  },
  seedMixed() {
    return v5((db) =>
      new ParticipantDatabase(db).write(replacementStores, async (wrapped) => {
        const tx = unwrap(wrapped);
        const { state, workspace, metadata } = await authority(tx);
        participating(state);
        if (state.request || state.owner)
          throw new Error('Fixture is already prepared');
        const { base } = mixedWorkspace();
        for (const key of Object.keys(
          baseCollections,
        ) as (keyof typeof baseCollections)[]) {
          for (const row of base[key]) await read(tx.objectStore(key).add(row));
        }
        if (base.settings.workspace)
          await read(tx.objectStore('settings').put(base.settings.workspace));
        await read(
          metadata.put({
            ...workspace,
            preferences: { ...base.settings.preferences, language: 'en' },
          }),
        );
      }),
    );
  },
  seedFocusSettings(automatic: boolean, long = true) {
    return change(async (tx) => {
      const { state } = await authority(tx);
      participating(state);
      if (state.request || state.owner)
        throw new Error('Focus fixture already active');
      await read(
        tx.objectStore('settings').put({
          ...defaultFocusSettings,
          breakTransition: automatic ? 'automatic' : 'manual',
          focusSessionsBeforeLongBreak: long ? 1 : 4,
        }),
      );
    });
  },
  deleteLinkedTask() {
    return ordinary((repository) =>
      repository.tasks.softDelete('handoff-task', toIsoInstant(new Date())),
    );
  },
  async prepare(request: string) {
    try {
      const result = await preparedCandidate.prepare(request);
      status('Verified preparation. Ready to check old connections.');
      return result;
    } catch (error) {
      status(
        'Preparation blocked. Return to participating tabs and review Focus.',
      );
      throw error;
    }
  },
  async begin(
    request: string,
    fault?: Parameters<PreparedCutover['commit']>[1],
  ) {
    status('Waiting for other connections.');
    try {
      await preparedCandidate.commit(request, fault);
      status('Candidate verified. Read-only fallback is available.');
    } catch (error) {
      status('Cutover was not verified. Check storage and retry or cancel.');
      throw error;
    } finally {
      if (preparedCandidate.phase === 'cancelled') {
        await cancelV5(request);
        status('Cancelled. Version 5 is still authoritative.');
      }
    }
  },
  cancelPending(request: string) {
    preparedCandidate.cancelPending(request);
  },
  verify(request: string) {
    return preparedCandidate.verify(request);
  },
  writerProbe() {
    return preparedCandidate.writerProbe();
  },
  canonical() {
    return preparedCandidate.canonical();
  },
};

declare global {
  interface Window {
    doopFocusHandoff: typeof handoff;
    doopPrepared: typeof prepared;
  }
}
if (preparedMode) window.doopPrepared = prepared;
window.doopCutover = candidate;
window.doopFocusHandoff = handoff;
