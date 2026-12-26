import {
  BackupOutput,
  decodeBackupFile,
  maxBackupBytes,
  serializeBackupValue,
} from '../persistence/backup';
import {
  readBoundedDocument,
  readFramedDocument,
  recoveryBudget,
  recoveryBytes,
  RecoveryError,
} from './legacy-reader';
import { assertMixed, type Mixed } from './mixed-contract';

export const baseCollections = {
  tasks: 'id',
  habits: 'id',
  schedules: 'id',
  completions: 'id',
  sessions: 'id',
} as const;
export const extensionCollections = {
  taskDetails: 'taskId',
  taskOrders: 'group',
  taskCompletionEvents: 'id',
  habitIcons: 'habitId',
  habitRules: 'id',
  habitDayTotals: 'id',
  habitHistoryEpochs: 'habitId',
  focusEvidence: 'sessionId',
  focusTombstones: 'sessionId',
  durationGoals: 'id',
} as const;

type Row = Record<string, unknown>;
const lexical = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

function canonicalObject(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalObject);
  if (value === null || typeof value !== 'object') return value;
  const row = value as Row;
  return Object.fromEntries(
    Object.keys(row)
      .sort(lexical)
      .map((key) => [key, canonicalObject(row[key])]),
  );
}

function sortedRows(rows: Row[], key: string): Row[] {
  return [...rows].sort((a, b) => lexical(String(a[key]), String(b[key])));
}

function writeObject(
  output: Pick<BackupOutput, 'append'>,
  object: Row,
  collections: Record<string, string>,
  check: () => void,
  children: Record<string, Record<string, string>> = {},
): void {
  output.append('{');
  Object.keys(object)
    .sort(lexical)
    .forEach((key, index) => {
      check();
      if (index) output.append(',');
      output.append(JSON.stringify(key));
      output.append(':');
      if (Object.hasOwn(collections, key)) {
        output.append('[');
        sortedRows(object[key] as Row[], collections[key]).forEach(
          (row, position) => {
            check();
            if (position) output.append(',');
            output.append(serializeBackupValue(canonicalObject(row) as object));
          },
        );
        output.append(']');
      } else if (Object.hasOwn(children, key)) {
        writeObject(output, object[key] as Row, children[key], check);
      } else {
        // This value can be a primitive or null as well as a nested object.
        output.append(
          serializeBackupValue(canonicalObject(object[key]) as object),
        );
      }
    });
  output.append('}');
}

const framedCollections = new Map([
  ['base', new Set(Object.keys(baseCollections))],
  ['extensions', new Set(Object.keys(extensionCollections))],
]);

export async function decodeRecoveryPortable(
  file: Blob,
  signal?: AbortSignal,
): Promise<Mixed> {
  const value = await readFramedDocument(file, framedCollections, signal);
  assertMixed(value);
  return value;
}

export async function encodeRecoveryPortable(
  value: unknown,
  signal?: AbortSignal,
): Promise<Blob> {
  const check = recoveryBudget(signal);
  assertMixed(value);
  const parts: Blob[] = [];
  let buffer = '';
  let bytes = 0;
  function flush() {
    if (!buffer) return;
    const chunk = new Blob([buffer]);
    bytes += chunk.size;
    if (bytes > recoveryBytes) throw new RecoveryError('file-limit');
    parts.push(chunk);
    buffer = '';
  }
  writeObject(
    {
      append(json) {
        if (buffer.length + json.length > 256 * 1024) flush();
        buffer += json;
        if (buffer.length >= 256 * 1024) flush();
      },
    },
    value,
    {},
    check,
    { base: baseCollections, extensions: extensionCollections },
  );
  flush();
  const file = new Blob(parts, { type: 'application/json' });
  // Do not expose output until a separate bounded read validates the complete file.
  await decodeRecoveryPortable(file, signal);
  return file;
}

export function encodePortable(
  value: unknown,
  check: () => void = () => undefined,
): Blob {
  assertMixed(value);
  const output = new BackupOutput();
  writeObject(output, value, {}, check, {
    base: baseCollections,
    extensions: extensionCollections,
  });
  check();
  return output.finish();
}

export async function decodePortable(
  file: Blob,
  signal?: AbortSignal,
): Promise<Mixed> {
  const value = await readBoundedDocument(file, maxBackupBytes, signal);
  assertMixed(value);
  return value;
}

export async function adoptLegacy(
  file: Blob,
  workspace: Mixed['workspace'],
): Promise<Mixed> {
  const result = await decodeBackupFile(file);
  if (!result.ok) throw new Error('Legacy backup: ' + result.reason);
  return portableFromLegacy(result.backup, workspace);
}

export function portableFromLegacy(
  base: Mixed['base'],
  workspace: Mixed['workspace'],
): Mixed {
  const model: Mixed = {
    format: 'doop-backup',
    version: 3,
    workspace,
    base,
    extensions: {
      taskDetails: [],
      taskOrders: [],
      taskCompletionEvents: [],
      habitIcons: [],
      habitOrder: null,
      habitRules: [],
      habitDayTotals: [],
      habitHistoryEpochs: [],
      focusEvidence: [],
      focusTombstones: [],
      focusCycle: null,
      focusCueSettings: null,
      durationGoals: [],
    },
  };
  assertMixed(model);
  return model;
}
