import {
  isIsoInstant,
  isLocalDate,
  type IsoInstant,
  type LocalDate,
} from '../clock/local-date';
import { weekdays, type Task } from '../domain/workspace-records';
import { habitActivityOn, weekdayOf } from '../domain/habit-history';
import {
  assertValidBackup,
  serializeBackupValue,
  type BackupV2,
} from '../persistence/backup';
import {
  choice,
  list,
  nullable,
  object,
} from '../persistence/record-validation';
import { quantity } from './quantity';
import { isStoredHabitIcon } from '../domain/habit-icons';
import { readSmallDocument } from './legacy-reader';

// Bounded synthetic profile for the H7-B proposal. No runtime routes use it.
type Guard<T> = (value: unknown) => value is T;
function shape<T>(fields: { [K in keyof T]: Guard<T[K]> }) {
  return object<T>(fields);
}
const text = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= 4096;
const boolean = (value: unknown): value is boolean =>
  typeof value === 'boolean';
const revision = (value: unknown): value is number =>
  typeof value === 'number' &&
  Number.isSafeInteger(value) &&
  value >= 0 &&
  !Object.is(value, -0);
const positive = (value: unknown): value is number =>
  revision(value) && value > 0;
export const cueSound = choice('bell', 'chime', 'soft-tone');
const offset = (value: unknown): value is number =>
  typeof value === 'number' &&
  Number.isInteger(value) &&
  Math.abs(value) < 1440;
const uid = (value: unknown): value is string =>
  typeof value === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(
    value,
  );
const baseGuard = (value: unknown): value is BackupV2 => {
  try {
    assertValidBackup(value);
    return true;
  } catch {
    return false;
  }
};

const interval = { from: isLocalDate, until: nullable(isLocalDate) };
const schedule = (
  value: unknown,
): value is
  | { kind: 'daily' }
  | { kind: 'weekdays'; days: (typeof weekdays)[number][] }
  | { kind: 'flexible-weekly'; days: number } =>
  shape({ kind: choice('daily') })(value) ||
  object(
    { kind: choice('weekdays'), days: list(choice(...weekdays)) },
    ({ days }) => days.length > 0 && new Set(days).size === days.length,
  )(value) ||
  object(
    { kind: choice('flexible-weekly'), days: positive },
    ({ days }) => days <= 7,
  )(value);
const target = object(
  {
    value: quantity,
    unit: shape({ id: text, label: text }),
  },
  ({ value, unit }) =>
    value > 0 &&
    unit.label.length <= 48 &&
    unit.label.trim() === unit.label &&
    !/[\p{Cc}\p{Cf}]/u.test(unit.label),
);
const unitSnapshot = shape({ total: quantity, target });
const totalFields = {
  id: uid,
  habitId: text,
  date: isLocalDate,
  ruleId: uid,
  epoch: revision,
  revision,
  total: quantity,
};
const legacyTotal = shape(totalFields);
const totalWithUnitHistory = shape({
  ...totalFields,
  previousUnits: list(unitSnapshot),
});
type GuardValue<T> = T extends Guard<infer Value> ? Value : never;
type PortableTotal = GuardValue<typeof legacyTotal> &
  Partial<Pick<GuardValue<typeof totalWithUnitHistory>, 'previousUnits'>>;
const habitTotal = (row: unknown): row is PortableTotal =>
  legacyTotal(row) || totalWithUnitHistory(row);

const extensions = shape({
  taskDetails: list(
    shape({
      taskId: text,
      revision,
      description: nullable(text),
      tags: list(text),
    }),
  ),
  taskOrders: list(
    shape({ group: choice('pending', 'completed'), revision, ids: list(text) }),
  ),
  taskCompletionEvents: list(
    shape({
      id: uid,
      taskId: text,
      transition: choice('completed', 'reopened'),
      at: isIsoInstant,
      date: isLocalDate,
      offsetMinutes: offset,
      sequence: positive,
    }),
  ),
  habitIcons: list(
    shape({
      habitId: text,
      revision,
      iconKey: isStoredHabitIcon,
    }),
  ),
  habitOrder: nullable(shape({ revision, ids: list(text) })),
  habitRules: list(
    shape({
      id: uid,
      habitId: text,
      revision,
      ...interval,
      kind: choice('binary', 'measurable'),
      schedule,
      target: nullable(target),
    }),
  ),
  habitDayTotals: list(habitTotal),
  habitHistoryEpochs: list(
    shape({
      habitId: text,
      epoch: revision,
      trackingFrom: isLocalDate,
      clearedAt: isIsoInstant,
    }),
  ),
  focusEvidence: list(
    shape({
      sessionId: text,
      revision,
      kind: choice('verified/live', 'verified/checkpoint'),
      segments: list(
        shape({
          from: isIsoInstant,
          until: isIsoInstant,
          focusedMs: positive,
          date: isLocalDate,
          offsetMinutes: offset,
        }),
      ),
    }),
  ),
  focusTombstones: list(
    shape({ sessionId: text, deletedAt: isIsoInstant, revision }),
  ),
  focusCycle: nullable(
    shape({
      completedFocusSessions: revision,
      pendingBreak: nullable(choice('short', 'long')),
    }),
  ),
  focusCueSettings: nullable(
    object(
      {
        revision,
        focusEnabled: boolean,
        breakEnabled: boolean,
        focusSound: nullable(cueSound),
        breakSound: nullable(cueSound),
        volume: revision,
      },
      ({ volume }) => volume <= 100,
    ),
  ),
  durationGoals: list(
    object(
      {
        id: uid,
        revision,
        ...interval,
        enabled: boolean,
        targetMinutes: positive,
      },
      ({ targetMinutes }) =>
        targetMinutes % 15 === 0 && targetMinutes >= 15 && targetMinutes <= 720,
    ),
  ),
});
interface PortableIdentity {
  lineageId: string;
  snapshotId: string;
  sourceRevision: number;
  clearedThrough?: number;
}
const identity = (value: unknown): value is PortableIdentity =>
  shape({ lineageId: uid, snapshotId: uid, sourceRevision: revision })(value) ||
  object(
    {
      lineageId: uid,
      snapshotId: uid,
      sourceRevision: revision,
      clearedThrough: revision,
    },
    (row) => row.clearedThrough <= row.sourceRevision,
  )(value);
const mixed = shape({
  format: choice('doop-backup'),
  version: choice(3),
  workspace: identity,
  base: baseGuard,
  extensions,
});
type Parsed<G> = G extends Guard<infer T> ? T : never;
export type Mixed = Parsed<typeof mixed>;

function groupRows<T>(rows: T[], keyOf: (row: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const key = keyOf(row);
    const group = groups.get(key);
    if (group) group.push(row);
    else groups.set(key, [row]);
  }
  return groups;
}

function unique(values: readonly string[]) {
  return values.length === new Set(values).size;
}

function sameKeys(values: string[], expected: string[]) {
  const expectedKeys = new Set(expected);
  return (
    unique(values) &&
    values.length === expected.length &&
    values.every((value) => expectedKeys.has(value))
  );
}

function dateAt(instant: IsoInstant, minutes: number) {
  return new Date(Date.parse(instant) - minutes * 60_000)
    .toISOString()
    .slice(0, 10);
}

function windows(rows: { from: LocalDate; until: LocalDate | null }[]) {
  const sorted = [...rows].sort((a, b) => a.from.localeCompare(b.from));
  return sorted.every(
    ({ from, until }, index) =>
      (until === null || from < until) &&
      (index === 0 ||
        (sorted[index - 1].until !== null && sorted[index - 1].until! <= from)),
  );
}

function validTaskEvents(
  events: Mixed['extensions']['taskCompletionEvents'],
  tasks: Map<string, Task>,
) {
  if (!unique(events.map(({ id }) => id))) return false;
  for (const [taskId, group] of groupRows(events, (event) => event.taskId)) {
    const rows = group.sort((a, b) => a.sequence - b.sequence);
    const last = rows.at(-1)!;
    const task = tasks.get(taskId);
    if (
      task?.status !==
        (last.transition === 'completed' ? 'completed' : 'pending') ||
      (last.transition === 'completed' && task.completedAt !== last.at)
    )
      return false;
    if (
      !rows.every(
        (row, index) =>
          row.sequence === index + 1 &&
          dateAt(row.at, row.offsetMinutes) === row.date &&
          (index === 0 ||
            (row.at >= rows[index - 1].at &&
              row.transition !== rows[index - 1].transition)),
      )
    )
      return false;
  }
  return true;
}

function validate(model: Mixed): boolean {
  const { base, extensions: e } = model;
  const tasks = new Map(base.tasks.map((row) => [row.id, row]));
  const habits = new Map(base.habits.map((row) => [row.id, row]));
  const sessions = new Map(base.sessions.map((row) => [row.id, row]));
  if (
    !unique(e.taskDetails.map((row) => row.taskId)) ||
    !e.taskDetails.every(
      ({ taskId, tags }) =>
        tasks.has(taskId) &&
        tags.length <= 32 &&
        unique(tags) &&
        tags.every((tag) => tag.trim() === tag && tag.length <= 64),
    ) ||
    !unique(e.taskOrders.map((row) => row.group)) ||
    !e.taskOrders.every(({ group, ids }) =>
      sameKeys(
        ids,
        base.tasks
          .filter((row) => !row.deletedAt && row.status === group)
          .map((row) => row.id),
      ),
    ) ||
    !validTaskEvents(e.taskCompletionEvents, tasks)
  )
    return false;

  if (
    !unique(e.habitIcons.map((row) => row.habitId)) ||
    !e.habitIcons.every((row) => habits.has(row.habitId)) ||
    (e.habitOrder &&
      !sameKeys(
        e.habitOrder.ids,
        base.habits.filter((row) => !row.deletedAt).map((row) => row.id),
      )) ||
    !unique(e.habitRules.map((row) => row.id)) ||
    !e.habitRules.every(
      (row) =>
        habits.has(row.habitId) &&
        (row.kind === 'measurable') === (row.target !== null),
    ) ||
    [...groupRows(e.habitRules, (row) => row.habitId).values()].some(
      (rows) => !windows(rows),
    ) ||
    !unique(e.habitHistoryEpochs.map((row) => row.habitId)) ||
    !e.habitHistoryEpochs.every((row) => habits.has(row.habitId)) ||
    !unique(e.habitDayTotals.map((row) => row.id)) ||
    !unique(
      e.habitDayTotals.map((row) =>
        JSON.stringify([row.habitId, row.date, row.epoch]),
      ),
    )
  )
    return false;
  const ruleById = new Map(e.habitRules.map((row) => [row.id, row]));
  const epochById = new Map(
    e.habitHistoryEpochs.map((row) => [row.habitId, row]),
  );
  const occurrenceKeys = new Set(
    base.completions.map((row) =>
      JSON.stringify([row.habitId, row.scheduledDate]),
    ),
  );
  for (const total of e.habitDayTotals) {
    const habit = habits.get(total.habitId);
    const rule = ruleById.get(total.ruleId);
    const history = epochById.get(total.habitId);
    const archivedOnly =
      rule?.kind === 'binary' &&
      total.total === 0 &&
      !!total.previousUnits?.length;
    if (
      !habit ||
      (habitActivityOn(habit, total.date) !== 'active' &&
        habit.deletedLocalDate !== total.date &&
        !habit.archivePeriods.some(({ from }) => from === total.date)) ||
      !rule ||
      (rule.kind !== 'measurable' && !archivedOnly) ||
      rule.habitId !== habit.id ||
      total.date < rule.from ||
      (rule.until !== null && total.date >= rule.until) ||
      (rule.schedule.kind === 'weekdays' &&
        !rule.schedule.days.includes(weekdayOf(total.date)) &&
        !(rule.from === total.date && total.revision < rule.revision)) ||
      total.epoch !== (history?.epoch ?? 0) ||
      (history && total.date < history.trackingFrom) ||
      (!archivedOnly &&
        occurrenceKeys.has(JSON.stringify([total.habitId, total.date])))
    )
      return false;
  }

  if (
    !unique(e.focusEvidence.map((row) => row.sessionId)) ||
    !unique(e.focusTombstones.map((row) => row.sessionId)) ||
    !e.focusTombstones.every((row) => sessions.has(row.sessionId)) ||
    !unique(e.durationGoals.map((row) => row.id)) ||
    !windows(e.durationGoals)
  )
    return false;
  for (const evidence of e.focusEvidence) {
    const session = sessions.get(evidence.sessionId);
    if (
      !session ||
      evidence.segments.length === 0 ||
      Math.abs(
        evidence.segments.reduce((sum, row) => sum + row.focusedMs, 0) -
          session.actualDurationSeconds * 1000,
      ) > 0.00001 ||
      !evidence.segments.every(
        (row, index) =>
          row.from >= session.startedAt &&
          row.until <= session.endedAt &&
          Date.parse(row.until) - Date.parse(row.from) === row.focusedMs &&
          dateAt(row.from, row.offsetMinutes) === row.date &&
          new Date(Date.parse(row.until) - 1 - row.offsetMinutes * 60_000)
            .toISOString()
            .slice(0, 10) === row.date &&
          (index === 0 || evidence.segments[index - 1].until <= row.from),
      )
    )
      return false;
  }
  return true;
}

export function assertMixed(value: unknown): asserts value is Mixed {
  if (!mixed(value) || !validate(value))
    throw new Error('Unsupported mixed recovery fixture');
}

export async function openMixed(file: Blob): Promise<Mixed> {
  const value = await readSmallDocument(file);
  if (!mixed(value) || !validate(value))
    throw new Error('Unsupported mixed recovery fixture');
  serializeBackupValue(value);
  return value;
}

export async function verifiedMixedCopy(model: Mixed): Promise<Blob> {
  if (!mixed(model) || !validate(model))
    throw new Error('Unsupported mixed recovery fixture');
  const file = new Blob([serializeBackupValue(model)], {
    type: 'application/json',
  });
  const decoded = await openMixed(file);
  if (JSON.stringify(decoded) !== JSON.stringify(model))
    throw new Error('Lossy mixed recovery fixture');
  return file;
}
