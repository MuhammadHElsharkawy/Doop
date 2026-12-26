import { unwrap } from 'idb';
import { encodeBackup } from '../../src/app/core/persistence/backup';
import { recordValidators } from '../../src/app/core/persistence/record-validation';
import { replacementStores } from '../../src/app/core/persistence/workspace.repository';
import { backupFixture } from '../protected-replace/fixtures';
import {
  CutoverProbe,
  openExisting,
  requireFixtureOrigin,
} from './browser-entry';
import { read } from './v6-compatibility';

type FocusEvidence =
  | 'idle'
  | 'running'
  | 'paused'
  | 'short-break'
  | 'long-break'
  | 'pending-break'
  | 'completion-pending'
  | 'uncertain'
  | 'other-tab';
type Handoff =
  'unconfirmed' | 'quiescent-fixture' | 'completion-pending' | 'other-tab';
let handoff: Handoff = 'unconfirmed';

async function requireIdle(tx: IDBTransaction): Promise<void> {
  const [activeRows, cycles] = await Promise.all([
    read(tx.objectStore('activeSession').count()),
    read(tx.objectStore('cycle').getAll(undefined, 2)),
  ]);
  if (
    activeRows !== 0 ||
    cycles.length > 1 ||
    cycles.some(
      (row) => !recordValidators.cycle(row) || row.pendingBreak !== null,
    ) ||
    handoff !== 'quiescent-fixture'
  )
    throw new Error('Focus is not verified idle');
}

async function withV5(
  action: (tx: IDBTransaction) => Promise<void>,
): Promise<void> {
  const db = await openExisting();
  try {
    if (db.version !== 5) throw new Error('Expected the disposable v5 fixture');
    const tx = db.transaction(replacementStores, 'readwrite');
    void tx.done.catch(() => undefined);
    try {
      await action(unwrap(tx));
    } catch (error) {
      tx.abort();
      throw error;
    }
    await tx.done;
  } finally {
    db.close();
  }
}

async function seedFocus(state: FocusEvidence): Promise<void> {
  const at = backupFixture().exportedAt;
  await withV5(async (tx) => {
    if (state === 'idle') return;
    if (state === 'pending-break') {
      await read(
        tx.objectStore('cycle').put({
          id: 'cycle',
          completedFocusSessions: 1,
          pendingBreak: 'short',
        }),
      );
      return;
    }
    await read(
      tx.objectStore('activeSession').add({
        id: 'active',
        sessionId: 'rehearsal-focus',
        type:
          state === 'short-break' || state === 'long-break' ? state : 'timer',
        status: state === 'paused' ? 'paused' : 'running',
        startedAt: at,
        resumedAt:
          state === 'paused' ? null : state === 'uncertain' ? 'unknown' : at,
        accumulatedActiveMs: 0,
        plannedDurationMs: 300_000,
        taskId: null,
        taskTitleSnapshot: null,
      }),
    );
  });
  if (state === 'completion-pending' || state === 'other-tab') handoff = state;
}

async function seedScale(rows: number, titleLength: number): Promise<number> {
  if (
    ![0, 10, 250, 2500, 3800].includes(rows) ||
    ![0, 16_000].includes(titleLength)
  )
    throw new Error('Unexpected rehearsal fixture size');
  const fixture = backupFixture('rehearsal');
  const title = 'a'.repeat(titleLength);
  const tasks = Array.from({ length: rows }, (_, i) => ({
    ...fixture.tasks[0],
    id: 'task-' + i,
    title: title || 'Synthetic task ' + i,
  }));
  const habits = Array.from({ length: Math.floor(rows / 4) }, (_, i) => ({
    ...fixture.habits[0],
    id: 'habit-' + i,
  }));
  const schedules = habits.map(({ id }) => ({
    ...fixture.schedules[0],
    id: 'schedule-' + id,
    habitId: id,
  }));
  const completions = habits.map(({ id }) => ({
    ...fixture.completions[0],
    id: 'completion-' + id,
    habitId: id,
  }));
  const sessions = tasks.map(({ id }, i) => ({
    ...fixture.sessions[0],
    id: 'session-' + i,
    taskId: id,
    taskTitleSnapshot: 'Synthetic task ' + i,
  }));
  if (rows)
    await withV5(async (tx) => {
      const products = { tasks, habits, schedules, completions, sessions };
      await Promise.all(
        Object.entries(products).flatMap(([name, records]) =>
          records.map((record) => read(tx.objectStore(name).add(record))),
        ),
      );
      await Promise.all([
        read(tx.objectStore('settings').put(fixture.settings.workspace)),
        read(
          tx.objectStore('cycle').put({
            id: 'cycle',
            completedFocusSessions: 2,
            pendingBreak: null,
          }),
        ),
        read(
          tx.objectStore('metadata').put({
            id: 'workspace',
            generation: 1,
            revision: 2,
            preferences: fixture.settings.preferences,
          }),
        ),
        read(
          tx.objectStore('metadata').add({
            id: 'receipt:clear:cutover-fixture',
            generation: 1,
            kind: 'clear-workspace',
          }),
        ),
      ]);
    });
  return new TextEncoder().encode(
    encodeBackup({
      ...fixture,
      tasks,
      habits,
      schedules,
      completions,
      sessions,
    }),
  ).byteLength;
}

export async function fingerprint(
  image: Awaited<ReturnType<CutoverProbe['snapshot']>>,
) {
  return Promise.all(
    [...image.rows].map(async ([store, rows]) => {
      const bytes = new TextEncoder().encode(JSON.stringify(rows));
      const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
      return {
        store,
        count: rows.length,
        bytes: bytes.byteLength,
        hash: [...hash]
          .map((byte) => byte.toString(16).padStart(2, '0'))
          .join(''),
      };
    }),
  );
}

requireFixtureOrigin('/__rehearsal');
const probe = new CutoverProbe(requireIdle);
window.doopCutover = probe;
const status = document.querySelector<HTMLElement>('#rollout-status')!;
setInterval(() => {
  const text =
    probe.phase === 'blocked'
      ? 'Upgrade waiting. Close other Doop tabs or windows, including suspended tabs.'
      : probe.phase === 'ready'
        ? 'Migration verified. Restore remains unavailable.'
        : probe.phase === 'failed'
          ? 'Migration blocked. Preserve this workspace and check storage or Focus.'
          : 'Checking disposable workspace.';
  if (status.textContent !== text) status.textContent = text;
}, 40);

declare global {
  interface Window {
    doopRehearsal: typeof rehearsal;
  }
}

const rehearsal = {
  seedFocus,
  seedScale,
  fingerprint,
  async focusSnapshot() {
    const db = await openExisting();
    try {
      const tx = db.transaction([
        'activeSession',
        'cycle',
        'sessions',
        'metadata',
      ]);
      return {
        version: db.version,
        rows: await Promise.all(
          ['activeSession', 'cycle', 'sessions', 'metadata'].map((store) =>
            read(unwrap(tx).objectStore(store).getAll()),
          ),
        ),
      };
    } finally {
      db.close();
    }
  },
  handoff(value: Handoff) {
    handoff = value;
  },
  async measure() {
    let previous = performance.now();
    let maxGapMs = 0;
    let heapSampleBytes = 0;
    const perf = performance as Performance & {
      memory?: { usedJSHeapSize: number };
    };
    const heapBeforeBytes = perf.memory?.usedJSHeapSize ?? null;
    const tick = () => {
      const now = performance.now();
      maxGapMs = Math.max(maxGapMs, now - previous);
      previous = now;
      heapSampleBytes = Math.max(
        heapSampleBytes,
        perf.memory?.usedJSHeapSize ?? 0,
      );
    };
    const estimateBefore = await navigator.storage.estimate();
    previous = performance.now();
    const pulse = setInterval(tick, 10);
    try {
      const before = await probe.prepare();
      await probe.begin();
      if (probe.phase !== 'ready') throw new Error(probe.error);
      tick();
      const estimateAfter = await navigator.storage.estimate();
      return {
        timings: probe.timing,
        maxGapMs,
        heapBeforeBytes,
        heapSampleBytes: heapSampleBytes || null,
        estimateBefore,
        estimateAfter,
        before: await fingerprint(before),
        after: await fingerprint(await probe.snapshot()),
      };
    } finally {
      clearInterval(pulse);
    }
  },
};
window.doopRehearsal = rehearsal;
