import { decodeBackupFile, maxBackupBytes } from '../persistence/backup';
import { createRecordId } from '../domain/record-id';
import {
  decodeRecoveryPortable,
  encodeRecoveryPortable,
  portableFromLegacy,
} from './codec';
import { convertOversizedLegacy } from './legacy-conversion';
import { readChunkBytes } from './legacy-reader';
import type { Mixed } from './mixed-contract';

function picker() {
  return (
    globalThis as typeof globalThis & {
      showSaveFilePicker?: (options: {
        suggestedName: string;
      }) => Promise<FileSystemFileHandle>;
    }
  ).showSaveFilePicker;
}

export function canVerifyExternalFile() {
  return globalThis.isSecureContext && typeof picker() === 'function';
}

async function verifyMatch(expected: Blob, actual: Blob) {
  if (actual.size !== expected.size) throw new Error('safety-mismatch');
  for (let offset = 0; offset < actual.size; offset += readChunkBytes) {
    const end = offset + readChunkBytes;
    const [before, after] = await Promise.all([
      expected.slice(offset, end).arrayBuffer(),
      actual.slice(offset, end).arrayBuffer(),
    ]);
    const right = new Uint8Array(after);
    if (new Uint8Array(before).some((byte, index) => byte !== right[index]))
      throw new Error('safety-mismatch');
  }
  await decodeRecoveryPortable(actual);
}

export class SafetyCopy {
  private handle?: FileSystemFileHandle;
  constructor(readonly file: Blob) {}

  async save() {
    this.handle = undefined;
    const choose = picker();
    if (!choose || !canVerifyExternalFile())
      throw new Error('safety-unavailable');
    const handle = await choose.call(globalThis, {
      suggestedName: 'doop-safety-' + createRecordId() + '.json',
    });
    const writer = await handle.createWritable();
    try {
      await writer.write(this.file);
      await writer.close();
    } catch (error) {
      await writer.abort().catch(() => undefined);
      throw error;
    }
    await verifyMatch(this.file, await handle.getFile());
    this.handle = handle;
  }

  async reverify() {
    if (!this.handle) throw new Error('safety-unavailable');
    try {
      await verifyMatch(this.file, await this.handle.getFile());
    } catch (cause) {
      throw new Error('safety-mismatch', { cause });
    }
  }
}

export async function inspectBackup(
  file: Blob,
): Promise<{ model: Mixed; portable: Blob }> {
  try {
    return { model: await decodeRecoveryPortable(file), portable: file };
  } catch {
    const workspace = {
      lineageId: createRecordId(),
      snapshotId: createRecordId(),
      sourceRevision: 0,
    };
    if (file.size > maxBackupBytes) {
      const portable = await convertOversizedLegacy(file, workspace);
      return { model: await decodeRecoveryPortable(portable), portable };
    }
    const parsed = await decodeBackupFile(file);
    if (!parsed.ok) throw new Error('invalid-backup');
    const model = portableFromLegacy(parsed.backup, workspace);
    return { model, portable: await encodeRecoveryPortable(model) };
  }
}
