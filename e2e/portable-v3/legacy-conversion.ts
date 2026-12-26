import type { BackupV2 } from '../../src/app/core/persistence/backup';
import {
  deleteLegacyStage,
  stageLegacy,
  visitVerifiedLegacy,
} from '../read-only-recovery/stage';
import {
  scanLegacy,
  type FramedRow,
} from '../read-only-recovery/legacy-reader';
import type { Mixed } from '../read-only-recovery/mixed-contract';
import { encodeRecoveryPortable, portableFromLegacy } from './codec';

const emptyCollections = () =>
  ({
    tasks: [],
    habits: [],
    schedules: [],
    completions: [],
    sessions: [],
  }) satisfies Pick<BackupV2, FramedRow['collection']>;

async function collect(
  read: (
    visit: (row: FramedRow) => void,
  ) => Promise<Pick<BackupV2, 'exportedAt' | 'settings'>>,
): Promise<BackupV2> {
  const collections: Pick<BackupV2, FramedRow['collection']> =
    emptyCollections();
  const header = await read(({ collection, value }) => {
    const rows: FramedRow['value'][] = collections[collection];
    rows.push(value);
  });
  return {
    format: 'doop-backup',
    version: 2,
    exportedAt: header.exportedAt,
    settings: header.settings,
    ...collections,
  };
}

export function scanOriginalLegacy(file: Blob): Promise<BackupV2> {
  return collect((visit) => scanLegacy(file, async (row) => visit(row)));
}

export async function convertOversizedLegacy(
  file: Blob,
  workspace: Mixed['workspace'],
  options: {
    signal?: AbortSignal;
    beforeWrite?: (count: number) => Promise<void>;
    afterStage?: () => void;
  } = {},
): Promise<Blob> {
  const name = 'doop-h7c-' + crypto.randomUUID();
  // stageLegacy itself removes only a stage that this invocation created.
  await stageLegacy(file, name, options);
  try {
    options.afterStage?.();
    options.signal?.throwIfAborted();
    const base = await collect((visit) =>
      visitVerifiedLegacy(name, visit, options.signal),
    );
    return await encodeRecoveryPortable(
      portableFromLegacy(base, workspace),
      options.signal,
    );
  } finally {
    await deleteLegacyStage(name);
  }
}
