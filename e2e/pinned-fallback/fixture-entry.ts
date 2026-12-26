import { wrap } from 'idb';
import { NativeWorkspace } from '../portable-v3/native-workspace';
import {
  schema,
  collections,
  version,
  protocol,
} from '../portable-v3/candidate-layout';
import {
  encodeRecoveryPortable,
  portableFromLegacy,
} from '../portable-v3/codec';
import { convertOversizedLegacy } from '../portable-v3/legacy-conversion';
import { mixedWorkspace } from '../portable-v3/fixture';
import { taskWrites } from '../portable-v3/task-packing';
import { recordValidators } from '../../src/app/core/persistence/record-validation';
import { defaultPreferences } from '../../src/app/core/preferences/preferences.contract';
import { decodeBackup } from '../../src/app/core/persistence/backup';

if (location.hostname !== '127.0.0.1' || location.pathname !== '/fixture')
  throw new Error('Disposable fixture page required');

function req<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
function committed(tx: IDBTransaction) {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error);
  });
}
function createLayout(db: IDBDatabase) {
  for (const row of schema.stores) {
    const store = db.createObjectStore(row.name);
    for (const index of row.indexes)
      store.createIndex(index.name, index.keyPath, index);
  }
}
async function open(name: string, target = version) {
  const opening = indexedDB.open(name, target);
  opening.onupgradeneeded = (event) => {
    if (event.oldVersion !== 0) opening.transaction?.abort();
    else if (target === version) createLayout(opening.result);
  };
  return req(opening);
}
async function seed(name: string, count = 0, arabic = false, proof = false) {
  const workspace = new NativeWorkspace(wrap(await open(name)));
  const model = mixedWorkspace(count, 2100);
  if (arabic) model.base.settings.preferences.language = 'ar';
  const token = await workspace.recover(
    await encodeRecoveryPortable(model),
    null,
  );
  await workspace.putDeviceLocalDraft('fixture draft stays local');
  model.workspace.snapshotId = crypto.randomUUID();
  model.workspace.sourceRevision++;
  await workspace.mutate(
    token,
    model,
    'seed-operation',
    'seed fixture receipt',
  );
  workspace.close();
  if (proof) {
    const source = await encodeRecoveryPortable(model);
    return Array.from(
      new Uint8Array(
        await crypto.subtle.digest('SHA-256', await source.arrayBuffer()),
      ),
      (byte) => byte.toString(16).padStart(2, '0'),
    ).join('');
  }
  return undefined;
}
async function inspectRaw(name: string) {
  const db = await req(indexedDB.open(name));
  const stores = [...db.objectStoreNames].sort();
  try {
    if (!stores.length) return { version: db.version, rows: [] };
    const tx = db.transaction(stores, 'readonly');
    const end = committed(tx);
    const rows = await Promise.all(
      stores.map(async (store) => {
        const object = tx.objectStore(store);
        const keys = req(object.getAllKeys());
        const values = req(object.getAll());
        return [store, await keys, await values];
      }),
    );
    await end;
    return { version: db.version, rows };
  } finally {
    db.close();
  }
}
async function seedOversized(name: string) {
  const source = document.querySelector<HTMLInputElement>('input')!.files![0];
  const portable = await convertOversizedLegacy(
    source,
    mixedWorkspace().workspace,
  );
  const target = new NativeWorkspace(wrap(await open(name)));
  try {
    await target.recover(portable, null, undefined, undefined, 'recovery');
    const digest = await crypto.subtle.digest(
      'SHA-256',
      await portable.arrayBuffer(),
    );
    return {
      size: portable.size,
      hash: Array.from(new Uint8Array(digest), (byte) =>
        byte.toString(16).padStart(2, '0'),
      ).join(''),
    };
  } finally {
    target.close();
  }
}

async function restoreFile(name: string) {
  const file = document.querySelector<HTMLInputElement>('input')!.files![0];
  const target = new NativeWorkspace(wrap(await open(name)));
  try {
    await target.recover(file, null, undefined, undefined, 'recovery');
    const again = await target.export(undefined, undefined, 'recovery');
    return {
      identical: (await again.text()) === (await file.text()),
      tasks: (await target.snapshot()).model.base.tasks.length,
    };
  } finally {
    target.close();
  }
}
async function change(name: string, reset: boolean) {
  const writer = new NativeWorkspace(wrap(await open(name)));
  try {
    const { model, witness } = await writer.snapshot();
    model.base.tasks[0].title = 'Concurrent title';
    model.workspace.snapshotId = crypto.randomUUID();
    model.workspace.sourceRevision++;
    if (reset) {
      const empty = portableFromLegacy(
        {
          ...model.base,
          tasks: [],
          habits: [],
          schedules: [],
          completions: [],
          sessions: [],
        },
        model.workspace,
      );
      await writer.recover(await encodeRecoveryPortable(empty), witness);
    } else
      await writer.mutate(witness, model, 'peer-operation', 'updated title');
  } finally {
    writer.close();
  }
}

async function fault(
  name: string,
  kind: 'marker' | 'record' | 'owner' | 'receipt' | 'layout',
) {
  if (kind === 'layout') {
    const opening = indexedDB.open(name, 6);
    opening.onupgradeneeded = () => opening.result.createObjectStore('control');
    (await req(opening)).close();
    return;
  }
  const store =
    kind === 'marker' ? 'control' : kind === 'record' ? 'tasks' : 'deviceLocal';
  const db = await open(name);
  try {
    const tx = db.transaction(store, 'readwrite');
    const end = committed(tx);
    if (kind === 'marker') {
      const head = await req(tx.objectStore(store).get('head'));
      tx.objectStore(store).put({ ...head, protocol: 'wrong-marker' }, 'head');
    } else if (kind === 'record')
      tx.objectStore(store).put(
        { value: { id: 'invalid' }, ids: ['invalid'] },
        'invalid',
      );
    else if (kind === 'owner')
      tx.objectStore(store).put({ state: 'uncertain' }, 'pendingFocus');
    else
      tx.objectStore(store).put(
        { intent: 'invalid', witness: null },
        'receipt:bad',
      );
    await end;
  } finally {
    db.close();
  }
}
async function missingMarker(name: string) {
  const db = await open(name);
  db.close();
}
function requestUpgrade(name: string, target: number, tag: string) {
  const opening = indexedDB.open(name, target);
  opening.onblocked = () => {
    document.documentElement.dataset[tag] = 'blocked';
  };
  opening.onsuccess = () => {
    document.documentElement.dataset[tag] = 'committed';
    opening.result.close();
  };
  opening.onerror = () => {
    document.documentElement.dataset[tag] = 'failed';
  };
}
let held: IDBDatabase | undefined;
async function hold(name: string) {
  held = await req(indexedDB.open(name));
}
function release() {
  held?.close();
  held = undefined;
}

// A narrow transpose of quiet synthetic historical fixtures inside versionchange.
// The migration coordinator and the production handoff are outside this artifact.
function transposeLegacy(holdBeforeCommit = false) {
  const phase = (state: string) => {
    document.documentElement.dataset['transposePhase'] = state;
    console.info('Legacy transpose', state);
  };
  phase('open-requested');
  const opening = indexedDB.open('doop-workspace', version);
  const mark = (state: string) => {
    phase(state);
    document.documentElement.dataset['transpose'] = state;
  };
  opening.onblocked = () => mark('blocked');
  opening.onerror = () => mark('aborted');
  opening.onsuccess = () => {
    opening.result.close();
    mark('committed');
  };
  opening.onupgradeneeded = (event) => {
    phase('versionchange');
    const tx = opening.transaction!;
    if (event.oldVersion !== 5) return tx.abort();
    void (async () => {
      const db = opening.result;
      const old = [...db.objectStoreNames];
      const [
        tasks,
        habits,
        schedules,
        completions,
        sessions,
        settings,
        metadata,
        active,
        cycle,
      ] = await Promise.all(
        [
          'tasks',
          'habits',
          'schedules',
          'completions',
          'sessions',
          'settings',
          'metadata',
          'activeSession',
          'cycle',
        ].map((name) => req(tx.objectStore(name).getAll())),
      );
      phase(active.length ? 'active-focus-found' : 'legacy-snapshot-read');
      if (
        active.length ||
        metadata.length !== 1 ||
        !recordValidators.metadata(metadata[0]) ||
        cycle.length > 1 ||
        !cycle.every(recordValidators.cycle)
      )
        return tx.abort();
      const wire = decodeBackup(
        JSON.stringify({
          format: 'doop-backup',
          version: 2,
          exportedAt: new Date().toISOString(),
          tasks,
          habits,
          schedules,
          completions,
          sessions,
          settings: {
            preferences: metadata[0].preferences ?? defaultPreferences,
            workspace: settings[0] ?? null,
          },
        }),
      );
      if (!wire.ok) return tx.abort();
      const model = portableFromLegacy(wire.backup, mixedWorkspace().workspace);
      if (cycle[0])
        model.extensions.focusCycle = {
          completedFocusSessions: cycle[0].completedFocusSessions,
          pendingBreak: cycle[0].pendingBreak,
        };
      for (const name of old) db.deleteObjectStore(name);
      createLayout(db);
      for (const { name, scope, key } of collections) {
        const store = tx.objectStore(name);
        if (name === 'tasks') {
          for (const [id, row] of taskWrites(model.base.tasks))
            store.add(row, id);
        } else {
          const rows = (
            model[scope] as unknown as Record<string, Record<string, unknown>[]>
          )[name];
          for (const value of rows) store.add({ value }, String(value[key]));
        }
      }
      tx.objectStore('control').add(
        {
          protocol,
          incarnation: crypto.randomUUID(),
          generation: metadata[0].generation + 1,
          revision: Math.max(
            metadata[0].revision + 1,
            metadata[0].generation + 1,
          ),
          data: {
            workspace: model.workspace,
            settings: model.base.settings,
            exportedAt: model.base.exportedAt,
            habitOrder: null,
            focusCycle: model.extensions.focusCycle,
            focusCueSettings: null,
          },
        },
        'head',
      );
      if (holdBeforeCommit) {
        mark('staged');
        const deadline = performance.now() + 30_000;
        while (performance.now() < deadline)
          await req(tx.objectStore('control').get('head'));
        tx.abort();
      }
    })().catch(() => {
      try {
        tx.abort();
      } catch {
        /* Already aborted. */
      }
    });
  };
}

const fixture = {
  seed,
  inspectRaw,
  seedOversized,
  restoreFile,
  change,
  fault,
  missingMarker,
  requestUpgrade,
  hold,
  release,
  transposeLegacy,
  future: async (name: string) => (await open(name, 7)).close(),
};
declare global {
  interface Window {
    pinnedFixture: typeof fixture;
  }
}
window.pinnedFixture = fixture;
