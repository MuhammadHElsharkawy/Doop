import { unwrap, type IDBPDatabase } from 'idb';
import type { WorkspaceSchema } from '../../src/app/core/database/workspace-database';
import type { WorkspaceMetadata } from '../../src/app/core/domain/workspace-records';
import { recordValidators } from '../../src/app/core/persistence/record-validation';
import { replacementStores } from '../../src/app/core/persistence/workspace.repository';

export const markerKey = 'compatibility:v6';
export const nextVersion = 6;
const protocol = 'doop-generation-fence-v1';

export type CompatibilityMarker = Readonly<{
  id: typeof markerKey;
  targetVersion: typeof nextVersion;
  protocol: typeof protocol;
  sourceMode: 'v5-upgrade';
  incarnationId: string;
  cutoverGeneration: number;
  cutoverRevision: number;
}>;

export function read<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export function createMarker(
  workspace: WorkspaceMetadata,
): CompatibilityMarker {
  return {
    id: markerKey,
    targetVersion: nextVersion,
    protocol,
    sourceMode: 'v5-upgrade',
    incarnationId: crypto.randomUUID(),
    cutoverGeneration: workspace.generation,
    cutoverRevision: workspace.revision,
  };
}

function counter(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function parseMarker(value: unknown): CompatibilityMarker {
  if (value === undefined)
    throw new Error('Committed compatibility marker required');
  if (
    !value ||
    typeof value !== 'object' ||
    Object.keys(value).length !== 7 ||
    !('id' in value) ||
    value.id !== markerKey ||
    !('targetVersion' in value) ||
    value.targetVersion !== nextVersion ||
    !('protocol' in value) ||
    value.protocol !== protocol ||
    !('sourceMode' in value) ||
    value.sourceMode !== 'v5-upgrade' ||
    !('incarnationId' in value) ||
    typeof value.incarnationId !== 'string' ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(
      value.incarnationId,
    ) ||
    !('cutoverGeneration' in value) ||
    !counter(value.cutoverGeneration) ||
    !('cutoverRevision' in value) ||
    !counter(value.cutoverRevision)
  )
    throw new Error('Invalid compatibility marker');
  return {
    id: value.id,
    targetVersion: value.targetVersion,
    protocol: value.protocol,
    sourceMode: value.sourceMode,
    incarnationId: value.incarnationId,
    cutoverGeneration: value.cutoverGeneration,
    cutoverRevision: value.cutoverRevision,
  };
}

export async function readAuthority(tx: IDBTransaction) {
  const store = tx.objectStore('metadata');
  const [rawMarker, workspace]: unknown[] = await Promise.all([
    read(store.get(markerKey)),
    read(store.get('workspace')),
  ]);
  const marker = parseMarker(rawMarker);
  if (!recordValidators.metadata(workspace))
    throw new Error('Invalid workspace metadata');
  const generationDelta = workspace.generation - marker.cutoverGeneration;
  const revisionDelta = workspace.revision - marker.cutoverRevision;
  if (generationDelta < 0 || revisionDelta < generationDelta)
    throw new Error('Compatibility marker anchor contradicts workspace');
  return { marker, workspace };
}

export function verifyLayout(db: IDBDatabase, tx: IDBTransaction): void {
  if (
    db.objectStoreNames.length !== replacementStores.length ||
    !replacementStores.every((name) => db.objectStoreNames.contains(name))
  )
    throw new Error('Unexpected workspace stores');
  for (const name of replacementStores) {
    const store = tx.objectStore(name);
    if (store.keyPath !== 'id' || store.autoIncrement)
      throw new Error('Unexpected workspace key path');
    const indexName =
      name === 'completions'
        ? 'byOccurrence'
        : name === 'schedules'
          ? 'byHabit'
          : null;
    if (
      store.indexNames.length !== (indexName ? 1 : 0) ||
      (indexName && !store.indexNames.contains(indexName))
    )
      throw new Error('Unexpected workspace indexes');
    if (indexName) {
      const index = store.index(indexName);
      const occurrence = name === 'completions';
      const key = occurrence ? ['habitId', 'scheduledDate'] : 'habitId';
      if (
        JSON.stringify(index.keyPath) !== JSON.stringify(key) ||
        index.unique !== occurrence ||
        index.multiEntry
      )
        throw new Error('Unexpected workspace index contract');
    }
  }
}

export async function verifyV6<Image>(
  db: IDBPDatabase<WorkspaceSchema>,
  inspect: (tx: IDBTransaction) => Promise<Image>,
) {
  if (db.version !== nextVersion)
    throw new Error('Expected actual opened version 6');
  const native = unwrap(db);
  if (
    !replacementStores.every((name) => native.objectStoreNames.contains(name))
  )
    throw new Error('Unexpected workspace stores');
  const tx = db.transaction(replacementStores);
  void tx.done.catch(() => undefined);
  verifyLayout(native, unwrap(tx));
  const [authority, image] = await Promise.all([
    readAuthority(unwrap(tx)),
    inspect(unwrap(tx)),
  ]);
  await tx.done;
  return { ...authority, image, version: db.version };
}
