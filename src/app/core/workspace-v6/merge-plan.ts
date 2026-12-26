import { toIsoInstant } from '../clock/local-date';
import { createRecordId } from '../domain/record-id';
import { collections } from './candidate-layout';
import { assertMixed, type Mixed } from './mixed-contract';

type Row = Record<string, unknown>;
type Group = Map<string, Row[]>;
type Version = Mixed['base']['settings']['workspace'];
const getRows = (model: Mixed, scope: 'base' | 'extensions', name: string) =>
  (model[scope] as unknown as Record<string, Row[]>)[name];
const stable = (value: unknown) =>
  JSON.stringify(value, (_, field: unknown) =>
    field && typeof field === 'object' && !Array.isArray(field)
      ? Object.fromEntries(
          Object.entries(field)
            .filter(([key]) => key !== 'revision')
            .sort(([a], [b]) => a.localeCompare(b)),
        )
      : field,
  );
const equal = (a: unknown, b: unknown) => stable(a) === stable(b);

export const mergePreferences = [
  'appearance',
  'language',
  'weekStartsOn',
  'focusDurationMinutes',
  'shortBreakDurationMinutes',
  'longBreakDurationMinutes',
  'focusSessionsBeforeLongBreak',
  'breakTransition',
  'ambientSound',
  'ambientVolume',
  'focusEnabled',
  'breakEnabled',
  'focusSound',
  'breakSound',
  'volume',
] as const;
export type MergePreference = (typeof mergePreferences)[number];

function groupRecords(model: Mixed) {
  const groups = new Map<string, Group>();
  const names = new Map<string, string>();
  for (const { name, scope } of collections) {
    if (name === 'taskOrders') continue;
    for (const row of getRows(model, scope, name)) {
      const group =
        name === 'durationGoals'
          ? 'durationGoals'
          : name === 'tasks' || name.startsWith('task')
            ? 'task:' + (row['taskId'] ?? row['id'])
            : name === 'sessions' || name.startsWith('focus')
              ? 'focus:' + (row['sessionId'] ?? row['id'])
              : 'habit:' + (row['habitId'] ?? row['id']);
      const members = groups.get(group) ?? new Map();
      const rows = members.get(name) ?? [];
      rows.push(row);
      members.set(name, rows);
      groups.set(group, members);
      if (typeof row['title'] === 'string' || typeof row['name'] === 'string')
        names.set(group, String(row['title'] ?? row['name']));
    }
  }
  return { groups, names };
}

function rowIdentity(name: string, row: Row, key: string) {
  if (name === 'completions') return row['scheduledDate'];
  if (name === 'habitDayTotals') return row['date'];
  if (name === 'taskCompletionEvents') return row['sequence'];
  return row[key];
}

function overlaps(rows: Row[], from: string, until: string) {
  const sorted = rows
    .slice()
    .sort((a, b) => String(a[from]).localeCompare(String(b[from])));
  return sorted.some((row, index) => {
    const previous = sorted[index - 1];
    return (
      previous &&
      (previous[until] === null || String(row[from]) < String(previous[until]))
    );
  });
}

function combine(current: Group, incoming: Group): Group | null {
  const joined: Group = new Map(current);
  for (const [name, rows] of incoming) {
    const key = collections.find((entry) => entry.name === name)?.key ?? 'id';
    const index = new Map(
      (current.get(name) ?? []).map((row) => [
        rowIdentity(name, row, key),
        row,
      ]),
    );
    for (const row of rows) {
      const id = rowIdentity(name, row, key);
      const existing = index.get(id);
      if (existing) {
        if (equal(existing, row)) continue;
        if (name !== 'completions' && name !== 'habitDayTotals') return null;
        // Unique occurrence identity is stronger than a generated row ID.
        if (!equal({ ...existing, id: row['id'] }, row)) return null;
      } else index.set(id, row);
    }
    const result = [...index.values()];
    if (
      ((name === 'habitRules' || name === 'durationGoals') &&
        overlaps(result, 'from', 'until')) ||
      (name === 'schedules' && overlaps(result, 'effectiveFrom', 'effectiveTo'))
    )
      return null;
    joined.set(name, result);
  }
  const epoch = joined.get('habitHistoryEpochs')?.[0];
  if (
    epoch &&
    ((joined.get('habitDayTotals') ?? []).some(
      (row) =>
        row['epoch'] !== epoch['epoch'] ||
        String(row['date']) < String(epoch['trackingFrom']),
    ) ||
      (joined.get('completions') ?? []).some(
        (row) => String(row['scheduledDate']) < String(epoch['trackingFrom']),
      ))
  )
    return null;
  if (
    current.has('focusTombstones') !== incoming.has('focusTombstones') &&
    current.has('sessions') &&
    incoming.has('sessions')
  )
    return null;
  return joined;
}

function protectedByClear(current: Mixed, incoming: Mixed) {
  const a = current.workspace;
  const b = incoming.workspace;
  return (
    (a.clearedThrough !== undefined &&
      (a.lineageId !== b.lineageId ||
        (b.clearedThrough ?? -1) < a.clearedThrough)) ||
    (b.clearedThrough !== undefined &&
      (a.lineageId !== b.lineageId ||
        (a.clearedThrough ?? -1) < b.clearedThrough))
  );
}

export function reviewMerge(
  current: Mixed,
  incoming: Mixed,
  recoverCleared = false,
) {
  const currentGroups = groupRecords(current);
  const importedGroups = groupRecords(incoming);
  const choices: {
    id: string;
    label: string;
    current: Group;
    incoming: Group;
  }[] = [];
  const selectedGroups = new Map(currentGroups.groups);
  const protectedHistory = protectedByClear(current, incoming);
  if (!protectedHistory || recoverCleared) {
    for (const [id, imported] of importedGroups.groups) {
      const original = currentGroups.groups.get(id);
      const combined = original ? combine(original, imported) : imported;
      if (!combined && original) {
        choices.push({
          id,
          label:
            currentGroups.names.get(id) ?? importedGroups.names.get(id) ?? id,
          current: original,
          incoming: imported,
        });
      } else if (combined) selectedGroups.set(id, combined);
    }
  }
  return { choices, selectedGroups, protectedHistory, current, incoming };
}

function mergeOrder(
  result: Mixed,
  current: Mixed,
  incoming: Mixed,
  allowImported: boolean,
) {
  const order = result.extensions;
  const imported = allowImported ? incoming.extensions : undefined;
  const revision = result.workspace.sourceRevision;
  const ids = (preferred: readonly string[], eligible: string[]) => {
    const live = new Set(eligible);
    return [
      ...new Set([...preferred.filter((id) => live.has(id)), ...eligible]),
    ];
  };
  if (current.extensions.habitOrder || imported?.habitOrder) {
    order.habitOrder = {
      revision,
      ids: ids(
        [
          ...(current.extensions.habitOrder?.ids ?? []),
          ...(imported?.habitOrder?.ids ?? []),
        ],
        result.base.habits.filter((row) => !row.deletedAt).map(({ id }) => id),
      ),
    };
  }
  for (const group of ['pending', 'completed'] as const) {
    const before = current.extensions.taskOrders.find(
      (row) => row.group === group,
    );
    const after = imported?.taskOrders.find((row) => row.group === group);
    if (before || after)
      order.taskOrders.push({
        group,
        revision,
        ids: ids(
          [...(before?.ids ?? []), ...(after?.ids ?? [])],
          result.base.tasks
            .filter((row) => !row.deletedAt && row.status === group)
            .map(({ id }) => id),
        ),
      });
  }
}

export function mergePreferenceValue(
  model: Mixed,
  key: MergePreference,
): unknown {
  if (key === 'appearance' || key === 'language')
    return model.base.settings.preferences[key];
  if (
    key === 'focusEnabled' ||
    key === 'breakEnabled' ||
    key === 'focusSound' ||
    key === 'breakSound' ||
    key === 'volume'
  )
    return model.extensions.focusCueSettings?.[key];
  return model.base.settings.workspace?.[key];
}

export function resolveMerge(
  review: ReturnType<typeof reviewMerge>,
  decisions: ReadonlyMap<string, 'keep' | 'import'>,
  preferences: ReadonlySet<MergePreference>,
  defaults: NonNullable<Version>,
  recoverCleared: boolean,
) {
  if (review.choices.some(({ id }) => !decisions.has(id)))
    throw new Error('unresolved-conflicts');
  const { current, incoming } = review;
  const result = structuredClone(current);
  const groups = new Map(review.selectedGroups);
  for (const choice of review.choices)
    if (decisions.get(choice.id) === 'import')
      groups.set(choice.id, choice.incoming);
  for (const { name, scope } of collections)
    getRows(result, scope, name).length = 0;
  for (const members of groups.values())
    for (const { name, scope } of collections)
      getRows(result, scope, name).push(...(members.get(name) ?? []));
  const revision = current.workspace.sourceRevision + 1;
  result.workspace = {
    ...current.workspace,
    snapshotId: createRecordId(),
    sourceRevision: revision,
  };
  result.base.exportedAt = toIsoInstant(new Date());
  const settings = result.base.settings;
  for (const key of preferences) {
    const value = mergePreferenceValue(incoming, key);
    if (value === undefined) continue;
    if (key === 'appearance' || key === 'language')
      Object.assign(settings.preferences, { [key]: value });
    else if (
      key === 'focusEnabled' ||
      key === 'breakEnabled' ||
      key === 'focusSound' ||
      key === 'breakSound' ||
      key === 'volume'
    ) {
      result.extensions.focusCueSettings ??= {
        revision,
        focusEnabled: false,
        breakEnabled: false,
        focusSound: null,
        breakSound: null,
        volume: 50,
      };
      Object.assign(result.extensions.focusCueSettings, {
        [key]: value,
        revision,
      });
    } else {
      settings.workspace ??= { ...defaults };
      Object.assign(settings.workspace, { [key]: value });
    }
  }
  mergeOrder(
    result,
    current,
    incoming,
    !review.protectedHistory || recoverCleared,
  );
  assertMixed(result);
  const comparison = (model: Mixed) => {
    const normalized = structuredClone(model);
    normalized.base.exportedAt = current.base.exportedAt;
    for (const { name, scope, key } of collections)
      getRows(normalized, scope, name).sort((a, b) =>
        String(a[key]).localeCompare(String(b[key])),
      );
    return { base: normalized.base, extensions: normalized.extensions };
  };
  const changed = !equal(comparison(current), comparison(result));
  return { model: result, changed };
}
