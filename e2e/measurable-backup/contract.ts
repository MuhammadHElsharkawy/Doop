import {
  addCalendarDays,
  isLocalDate,
  type LocalDate,
} from '../../src/app/core/clock/local-date';
import {
  habitActivityOn,
  scheduleOn,
  weekdayOf,
} from '../../src/app/core/domain/habit-history';
import {
  assertValidBackup,
  BackupExportError,
  BackupOutput,
  decodeBackup,
  maxBackupBytes,
  maxBackupDepth,
  maxBackupStructure,
  serializeBackupValue,
  type BackupV2,
} from '../../src/app/core/persistence/backup';
import {
  choice,
  list,
  object,
} from '../../src/app/core/persistence/record-validation';

import { quantity } from '../../src/app/core/workspace-v6/quantity';
export {
  maxQuantity,
  quantity,
} from '../../src/app/core/workspace-v6/quantity';
const text = (value: unknown): value is string => typeof value === 'string';
const id = (value: unknown): value is string =>
  text(value) &&
  value.trim().length > 0 &&
  value.length <= 128 &&
  value === value.trim();
const counter = (value: unknown): value is number =>
  typeof value === 'number' &&
  Number.isSafeInteger(value) &&
  value >= 0 &&
  !Object.is(value, -0);
const positive = (value: unknown): value is number =>
  counter(value) && value > 0;
const targetQuantity = (value: unknown): value is number =>
  quantity(value) && value > 0;
const unitLabel = (value: unknown): value is string =>
  text(value) &&
  value.trim() === value &&
  value.length > 0 &&
  value.length <= 48 &&
  !/[\p{Cc}\p{Cf}]/u.test(value);

export function parseQuantity(input: string): number | null {
  const match = /^(0|[1-9][0-9]{0,8})(?:\.([0-9]{1,3}))?$/.exec(input);
  if (!match) return null;
  return Number(match[1]) * 1000 + Number((match[2] ?? '').padEnd(3, '0'));
}

export interface WorkspaceEvidence {
  id: string;
  generation: number;
  revision: number;
}

export interface TargetVersion {
  id: string;
  habitId: string;
  from: LocalDate;
  revision: number;
  unit: { id: string; label: string };
  target: number;
}

export interface DailyTotal {
  id: string;
  habitId: string;
  date: LocalDate;
  targetId: string;
  total: number;
  revision: number;
}

export interface BackupV3 {
  format: 'doop-backup';
  version: 3;
  workspace: WorkspaceEvidence;
  base: BackupV2;
  targets: TargetVersion[];
  totals: DailyTotal[];
}

const isBase = (value: unknown): value is BackupV2 => {
  try {
    assertValidBackup(value);
    return true;
  } catch {
    return false;
  }
};
export const isTarget = object<TargetVersion>({
  id,
  habitId: id,
  from: isLocalDate,
  revision: positive,
  unit: object<TargetVersion['unit']>({ id, label: unitLabel }),
  target: targetQuantity,
});
const isTotal = object<DailyTotal>({
  id,
  habitId: id,
  date: isLocalDate,
  targetId: id,
  total: quantity,
  revision: positive,
});
const isV3 = object<BackupV3>({
  format: choice('doop-backup'),
  version: choice(3),
  workspace: object<WorkspaceEvidence>({
    id,
    generation: counter,
    revision: counter,
  }),
  base: isBase,
  targets: list(isTarget),
  totals: list(isTotal),
});

export function targetOn(
  versions: readonly TargetVersion[],
  date: LocalDate,
): TargetVersion | undefined {
  return versions.reduce<TargetVersion | undefined>(
    (previous, next) =>
      next.from <= date &&
      (!previous ||
        next.from > previous.from ||
        (next.from === previous.from && next.revision > previous.revision))
        ? next
        : previous,
    undefined,
  );
}

function coherent(backup: BackupV3): boolean {
  const habits = new Map(backup.base.habits.map((row) => [row.id, row]));
  const targets = new Map<string, TargetVersion>();
  const earliest = new Map<string, TargetVersion>();
  const revisions = new Set<string>();
  for (const row of backup.targets) {
    const habit = habits.get(row.habitId);
    const key = JSON.stringify([row.habitId, row.revision]);
    const first = earliest.get(row.habitId);
    if (
      !habit ||
      row.from < habit.startDate ||
      targets.has(row.id) ||
      revisions.has(key) ||
      (first &&
        (first.unit.id !== row.unit.id || first.unit.label !== row.unit.label))
    )
      return false;
    if (!first || row.from < first.from) earliest.set(row.habitId, row);
    targets.set(row.id, row);
    revisions.add(key);
  }
  for (const [habitId, row] of earliest)
    if (habits.get(habitId)?.startDate !== row.from) return false;
  // First slice fixes kind at creation. A binary row for a measurable habit is ambiguous.
  if (backup.base.completions.some(({ habitId }) => earliest.has(habitId)))
    return false;

  const dates = new Set<string>();
  const ids = new Set<string>();
  for (const row of backup.totals) {
    const target = targets.get(row.targetId);
    const key = JSON.stringify([row.habitId, row.date]);
    if (
      !target ||
      target.habitId !== row.habitId ||
      target.from > row.date ||
      ids.has(row.id) ||
      dates.has(key)
    )
      return false;
    ids.add(row.id);
    dates.add(key);
  }
  return true;
}

type Failure =
  | 'too-large'
  | 'resource-limit'
  | 'invalid-json'
  | 'unsupported-version'
  | 'invalid-data'
  | 'invalid-references'
  | 'serialization'
  | 'validation'
  | 'unexpected';
export type PortableRead =
  { ok: true; backup: BackupV2 | BackupV3 } | { ok: false; reason: Failure };

const exactNumericFields = new Set([
  'target',
  'total',
  'generation',
  'revision',
]);

function canonicalIntegerAfter(json: string, colon: number): boolean {
  let start = colon + 1;
  while (/[ \t\r\n]/.test(json[start] ?? '')) start++;
  const chunk = json.slice(start, start + 17);
  return /^(?:0|[1-9][0-9]{0,15})(?=[,}\] \t\r\n])/.test(chunk);
}

// A syntactic preflight bounds JSON.parse and rejects ambiguous duplicate object keys.
function preflight(json: string): { limit: boolean; ambiguous: boolean } {
  const stack: (Set<string> | null)[] = [];
  let structure = 0;
  let ambiguous = false;
  for (let i = 0; i < json.length; i++) {
    const character = json[i];
    if (character === '"') {
      const start = i++;
      for (; i < json.length && json[i] !== '"'; i++) if (json[i] === '\\') i++;
      let next = i + 1;
      while (
        json[next] === ' ' ||
        json[next] === '\t' ||
        json[next] === '\r' ||
        json[next] === '\n'
      )
        next++;
      const keys = stack.at(-1);
      if (keys && json[next] === ':') {
        if (i - start > 768) ambiguous = true;
        else {
          const key: unknown = JSON.parse(json.slice(start, i + 1));
          if (!text(key) || keys.has(key)) ambiguous = true;
          else {
            keys.add(key);
            if (
              exactNumericFields.has(key) &&
              !canonicalIntegerAfter(json, next)
            )
              ambiguous = true;
          }
        }
      }
    } else if (character === '{' || character === '[') {
      stack.push(character === '{' ? new Set() : null);
      if (stack.length > maxBackupDepth) return { limit: true, ambiguous };
      structure++;
    } else if (character === '}' || character === ']') stack.pop();
    else if (character === ':' || character === ',') structure++;
    if (structure > maxBackupStructure) return { limit: true, ambiguous };
  }
  return { limit: false, ambiguous };
}

export async function decodePortable(file: Blob): Promise<PortableRead> {
  if (file.size > maxBackupBytes) return { ok: false, reason: 'too-large' };
  let json: string;
  try {
    json = new TextDecoder('utf-8', { fatal: true }).decode(
      await file.arrayBuffer(),
    );
  } catch {
    return { ok: false, reason: 'invalid-json' };
  }
  try {
    const { limit, ambiguous } = preflight(json);
    if (limit) return { ok: false, reason: 'resource-limit' };
    const value: unknown = JSON.parse(json);
    if (
      !value ||
      typeof value !== 'object' ||
      !('version' in value) ||
      value.version !== 3
    )
      return decodeBackup(json);
    if (ambiguous || !isV3(value)) return { ok: false, reason: 'invalid-data' };
    if (!coherent(value)) return { ok: false, reason: 'invalid-references' };
    return { ok: true, backup: value };
  } catch {
    return { ok: false, reason: 'invalid-json' };
  }
}

export function adoptLegacy(
  base: BackupV2,
  workspace: WorkspaceEvidence,
): BackupV3 {
  assertValidBackup(base);
  return {
    format: 'doop-backup',
    version: 3,
    workspace,
    base,
    targets: [],
    totals: [],
  };
}

function sameData(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true;
  if (Array.isArray(left))
    return (
      Array.isArray(right) &&
      left.length === right.length &&
      left.every((value, index) => sameData(value, right[index]))
    );
  if (
    !left ||
    !right ||
    typeof left !== 'object' ||
    typeof right !== 'object' ||
    Array.isArray(right)
  )
    return false;
  const fields = Object.entries(left);
  return (
    fields.length === Object.keys(right).length &&
    fields.every(
      ([key, value]) =>
        Object.hasOwn(right, key) &&
        sameData(value, (right as Record<string, unknown>)[key]),
    )
  );
}

export async function encodeV3(
  backup: BackupV3,
  signal?: AbortSignal,
): Promise<Blob> {
  signal?.throwIfAborted();
  if (!isV3(backup) || !coherent(backup))
    throw new BackupExportError('invalid-data');
  const output = new BackupOutput();
  const value = (part: object | string) => {
    signal?.throwIfAborted();
    output.append(serializeBackupValue(part));
  };
  const rows = (name: string, records: readonly object[]) => {
    output.append(',' + JSON.stringify(name) + ':[');
    records.forEach((row, index) => {
      if (index) output.append(',');
      value(row);
    });
    output.append(']');
  };
  output.append('{"format":"doop-backup","version":3,"workspace":');
  value(backup.workspace);
  output.append(',"base":{"format":"doop-backup","version":2,"exportedAt":');
  value(backup.base.exportedAt);
  for (const key of [
    'tasks',
    'habits',
    'schedules',
    'completions',
    'sessions',
  ] as const)
    rows(key, backup.base[key]);
  output.append(',"settings":');
  value(backup.base.settings);
  output.append('}');
  rows('targets', backup.targets);
  rows('totals', backup.totals);
  output.append('}');
  const file = output.finish();
  const result = await decodePortable(file);
  signal?.throwIfAborted();
  if (!result.ok) throw new BackupExportError(result.reason);
  if (!sameData(backup, result.backup))
    throw new BackupExportError('validation');
  return file;
}

export function outcome(backup: BackupV3, habitId: string, today: LocalDate) {
  const habit = backup.base.habits.find((row) => row.id === habitId);
  if (!habit || habit.deletedLocalDate === 'unknown') return null;
  const schedules = backup.base.schedules.filter(
    (row) => row.habitId === habitId,
  );
  const targets = backup.targets.filter((row) => row.habitId === habitId);
  const totals = new Map(
    backup.totals
      .filter((row) => row.habitId === habitId)
      .map((row) => [row.date, row.total]),
  );
  const binary = new Set(
    backup.base.completions
      .filter((row) => row.habitId === habitId)
      .map((row) => row.scheduledDate),
  );
  let eligible = 0,
    completed = 0,
    longest = 0,
    streak = 0;
  let partial = false,
    currentKnown = true;
  for (
    let date = habit.startDate;
    date <= today;
    date = addCalendarDays(date, 1)
  ) {
    const schedule = scheduleOn(schedules, date);
    const target = targetOn(targets, date);
    if (habitActivityOn(habit, date) !== 'active') {
      streak = 0;
      currentKnown = true;
    } else if (!schedule || (targets.length && !target)) {
      partial = true;
      currentKnown = false;
      streak = 0;
    } else if (schedule.weekdays.includes(weekdayOf(date))) {
      const done = target
        ? (totals.get(date) ?? 0) >= target.target
        : binary.has(date);
      if (done) {
        eligible++;
        completed++;
        longest = Math.max(longest, ++streak);
      } else if (date !== today) {
        eligible++;
        currentKnown = true;
        streak = 0;
      }
    }
    if (date === today) break;
  }
  return {
    eligible,
    completed,
    current: currentKnown ? streak : null,
    longest,
    partial,
  };
}
