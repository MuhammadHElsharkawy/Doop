import { wrap } from 'idb';
import { requireFixtureOrigin } from '../legacy-cutover/browser-entry';
import { read } from '../legacy-cutover/v6-compatibility';
import { schema, type Head } from '../portable-v3/candidate-layout';
import { encodeRecoveryPortable } from '../portable-v3/codec';
import { metrics, mixedWorkspace } from '../portable-v3/fixture';
import { NativeWorkspace } from '../portable-v3/native-workspace';
import { authorityData, cutoverKey } from './admission';

requireFixtureOrigin('/__h8g-fixture');
const name = 'doop-workspace';
async function create(target: string, version = schema.version) {
  const req = indexedDB.open(target, version);
  req.onupgradeneeded = (e) => {
    if (e.oldVersion) {
      req.transaction?.abort();
      return;
    }
    if (version !== schema.version) return;
    for (const row of schema.stores) {
      const store = req.result.createObjectStore(row.name);
      for (const index of row.indexes)
        store.createIndex(index.name, index.keyPath, index);
    }
  };
  return wrap(await read(req));
}
async function seed(
  request: string,
  fault?: 'missing' | 'unknown' | 'future' | 'default-week',
) {
  const db = await create(name, fault === 'future' ? 7 : 6);
  try {
    if (fault === 'future' || fault === 'missing') return;
    const model = mixedWorkspace(128);
    if (fault === 'default-week' && model.base.settings.workspace)
      model.base.settings.workspace.weekStartsOn = null;
    await new NativeWorkspace(db).recover(
      await encodeRecoveryPortable(model),
      null,
    );
    const tx = db.transaction(
      ['control', 'deviceLocal', 'taskDetails'],
      'readwrite',
    );
    const head = (await tx.objectStore('control').get('head')) as Head;
    await tx.objectStore('deviceLocal').add(
      {
        intent: JSON.stringify({ request, workspace: head.data.workspace }),
        witness: authorityData(head),
      },
      cutoverKey(request),
    );
    await tx.objectStore('deviceLocal').add('Unpublished local draft', 'draft');
    if (fault === 'unknown') {
      const details = tx.objectStore('taskDetails');
      const key = (await details.getAllKeys())[0];
      const row = await details.get(key);
      await details.put(
        { value: { ...row.value, unfamiliarRequiredField: true } },
        key,
      );
    }
    await tx.done;
    return { model, metrics: metrics(model) };
  } finally {
    db.close();
  }
}
async function independentCopy(includeFixtureMetrics = true) {
  const file = document.querySelector<HTMLInputElement>('input')!.files![0];
  const db = await create('doop-h8g-recovered-' + crypto.randomUUID());
  try {
    const workspace = new NativeWorkspace(db);
    await workspace.recover(file, null, undefined, undefined, 'recovery');
    const source = await workspace.snapshot();
    return {
      model: source.model,
      metrics: includeFixtureMetrics ? metrics(source.model) : undefined,
      identical:
        (await (
          await workspace.export(undefined, undefined, 'recovery')
        ).text()) === (await file.text()),
    };
  } finally {
    db.close();
  }
}
async function local(key: string) {
  const db = await create(name);
  try {
    return db.get('deviceLocal', key);
  } finally {
    db.close();
  }
}
async function changeGeneration() {
  const db = await create(name);
  try {
    const tx = db.transaction(['control', 'deviceLocal'], 'readwrite');
    const store = tx.objectStore('control');
    const head = (await store.get('head')) as Head;
    await store.put(
      { ...head, generation: head.generation + 1, revision: head.revision + 1 },
      'head',
    );
    await tx.objectStore('deviceLocal').clear();
    await tx.done;
  } finally {
    db.close();
  }
}

declare global {
  interface Window {
    doopServiceFixture: {
      seed: typeof seed;
      independentCopy: typeof independentCopy;
      local: typeof local;
      changeGeneration: typeof changeGeneration;
    };
  }
}
window.doopServiceFixture = { seed, independentCopy, local, changeGeneration };
