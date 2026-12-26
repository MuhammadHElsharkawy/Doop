import { isIsoInstant, type IsoInstant } from '../clock/local-date';
import type { WorkspaceRecords } from '../domain/workspace-records';
import { validScheduleHistory } from '../domain/habit-history';
import type { Preferences } from '../preferences/preferences.contract';
import {
  choice,
  isPreferences,
  isLegacyHabitRecord,
  list,
  nullable,
  object,
  recordValidators,
  upgradeLegacyHabit,
} from './record-validation';

export interface BackupV2 {
  format: 'doop-backup';
  version: 2;
  exportedAt: IsoInstant;
  tasks: WorkspaceRecords['tasks'][];
  habits: WorkspaceRecords['habits'][];
  schedules: WorkspaceRecords['schedules'][];
  completions: WorkspaceRecords['completions'][];
  sessions: WorkspaceRecords['sessions'][];
  settings: {
    preferences: Preferences;
    workspace: WorkspaceRecords['settings'] | null;
  };
}

const backupFields = {
  format: choice('doop-backup' as const),
  exportedAt: isIsoInstant,
  tasks: list(recordValidators.tasks),
  schedules: list(recordValidators.schedules),
  completions: list(recordValidators.completions),
  sessions: list(recordValidators.sessions),
  settings: object<BackupV2['settings']>({
    preferences: isPreferences,
    workspace: nullable(recordValidators.settings),
  }),
};

const isBackup = object<BackupV2>({
  ...backupFields,
  version: choice(2),
  habits: list(recordValidators.habits),
});
type LegacyBackup = Omit<BackupV2, 'version' | 'habits'> & {
  version: 1;
  habits: Omit<WorkspaceRecords['habits'], 'deletedLocalDate'>[];
};
const isLegacyBackup = object<LegacyBackup>({
  ...backupFields,
  version: choice(1),
  habits: list(isLegacyHabitRecord),
});

export const maxBackupBytes = 64 * 1024 * 1024;
export const maxBackupStructure = 2_000_000;
export const maxBackupDepth = 16;

type DecodeFailure =
  | 'too-large'
  | 'resource-limit'
  | 'invalid-json'
  | 'unsupported-version'
  | 'invalid-data'
  | 'invalid-references';

export class BackupExportError extends Error {
  constructor(
    readonly reason:
      DecodeFailure | 'serialization' | 'validation' | 'unexpected',
  ) {
    super('Backup export failed: ' + reason);
  }
}

export type BackupDecodeResult =
  | { ok: true; backup: BackupV2 }
  | {
      ok: false;
      reason: DecodeFailure;
    };

export function decodeBackup(json: string): BackupDecodeResult {
  if (
    json.length > maxBackupBytes ||
    (json.length > maxBackupBytes / 3 &&
      new TextEncoder().encode(json).length > maxBackupBytes)
  ) {
    return { ok: false, reason: 'too-large' };
  }

  if (new BackupStructureBudget().exceededBy(json))
    return { ok: false, reason: 'resource-limit' };

  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    return { ok: false, reason: 'invalid-json' };
  }

  if (
    typeof value === 'object' &&
    value !== null &&
    'format' in value &&
    value.format === 'doop-backup' &&
    'version' in value &&
    value.version !== 1 &&
    value.version !== 2
  ) {
    return { ok: false, reason: 'unsupported-version' };
  }

  if (isLegacyBackup(value)) {
    try {
      value = {
        ...value,
        version: 2,
        habits: value.habits.map(upgradeLegacyHabit),
      };
    } catch {
      return { ok: false, reason: 'invalid-data' };
    }
  }

  if (!isBackup(value) || !hasUniqueRecords(value))
    return { ok: false, reason: 'invalid-data' };
  if (!validScheduleHistory(value.habits, value.schedules))
    return { ok: false, reason: 'invalid-references' };
  return { ok: true, backup: value };
}

class BackupStructureBudget {
  private depth = 0;
  private structure = 0;
  private quoted = false;
  private escaped = false;

  exceededBy(json: string): boolean {
    for (let index = 0; index < json.length; index++) {
      const character = json.charCodeAt(index);
      if (this.quoted) {
        if (this.escaped) this.escaped = false;
        else if (character === 92) this.escaped = true;
        else if (character === 34) this.quoted = false;
      } else if (character === 34) this.quoted = true;
      else if (character === 91 || character === 123) {
        if (++this.depth > maxBackupDepth) return true;
        this.structure++;
      } else if (character === 93 || character === 125) this.depth--;
      else if (character === 44 || character === 58) this.structure++;
      if (this.structure > maxBackupStructure) return true;
    }
    return false;
  }
}

export function serializeBackupValue(value: object | string): string {
  try {
    return JSON.stringify(value, (_key, part: unknown) => {
      if (typeof part === 'string' && part.length > maxBackupBytes)
        throw new BackupExportError('too-large');
      if (
        Object.is(part, -0) ||
        (Array.isArray(part) && Object.keys(part).length !== part.length)
      )
        throw new BackupExportError('validation');
      return part;
    });
  } catch (error) {
    if (error instanceof BackupExportError) throw error;
    throw new BackupExportError('serialization');
  }
}

// Callers append whole JSON tokens or punctuation, never half a string token.
export class BackupOutput {
  private readonly structure = new BackupStructureBudget();
  private readonly parts: Blob[] = [];
  private pending = '';
  private bytes = 0;

  append(json: string): void {
    if (this.pending.length + json.length > 256 * 1024) this.flush();
    if (this.bytes + this.pending.length + json.length > maxBackupBytes)
      throw new BackupExportError('too-large');
    if (this.structure.exceededBy(json))
      throw new BackupExportError('resource-limit');
    this.pending += json;
    if (this.pending.length >= 256 * 1024) this.flush();
  }

  private flush(): void {
    if (!this.pending) return;
    const part = new Blob([this.pending]);
    this.bytes += part.size;
    if (this.bytes > maxBackupBytes) throw new BackupExportError('too-large');
    this.parts.push(part);
    this.pending = '';
  }

  finish(): Blob {
    this.flush();
    return new Blob(this.parts, { type: 'application/json' });
  }
}

export async function decodeBackupFile(
  file: Blob,
): Promise<BackupDecodeResult> {
  if (file.size > maxBackupBytes) return { ok: false, reason: 'too-large' };
  const bytes = await file.arrayBuffer();
  return decodeBackup(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
}

export async function validateBackupOutput(file: Blob): Promise<Blob> {
  try {
    const result = await decodeBackupFile(file);
    if (!result.ok) throw new BackupExportError(result.reason);
    return file;
  } catch (error) {
    if (error instanceof BackupExportError) throw error;
    throw new BackupExportError('unexpected');
  }
}

export function encodeBackup(backup: BackupV2): string {
  assertValidBackup(backup);
  const json = serializeBackupValue(backup);
  const result = decodeBackup(json);
  if (!result.ok) throw new BackupExportError(result.reason);
  return json;
}

export function assertValidBackup(value: unknown): asserts value is BackupV2 {
  if (
    !isBackup(value) ||
    !hasUniqueRecords(value) ||
    !validScheduleHistory(value.habits, value.schedules)
  )
    throw new TypeError('Invalid backup');
}

function hasUniqueRecords(backup: BackupV2): boolean {
  const { tasks, habits, schedules, completions, sessions } = backup;
  const collections: (readonly { id: string }[])[] = [
    tasks,
    habits,
    schedules,
    completions,
    sessions,
  ];
  if (
    !collections.every(
      (records) => new Set(records.map(({ id }) => id)).size === records.length,
    )
  )
    return false;
  if (
    new Set(
      completions.map(({ habitId, scheduledDate }) =>
        JSON.stringify([habitId, scheduledDate]),
      ),
    ).size !== completions.length
  )
    return false;

  return true;
}
