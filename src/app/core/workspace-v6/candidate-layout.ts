import { assertMixed, type Mixed } from './mixed-contract';
import { baseCollections, extensionCollections } from './codec';

export const version = 6;
export const protocol = 'doop-h8b-portable-2';
export const control = 'control';
export const local = 'deviceLocal';
export const collections = [
  ...Object.entries(baseCollections).map(([name, key]) => ({
    name,
    key,
    scope: 'base' as const,
  })),
  ...Object.entries(extensionCollections).map(([name, key]) => ({
    name,
    key,
    scope: 'extensions' as const,
  })),
];
export const storeNames = [
  control,
  local,
  ...collections.map(({ name }) => name),
];
export const uniqueIndexes = [
  {
    store: 'taskCompletionEvents',
    name: 'sequence',
    path: ['value.taskId', 'value.sequence'],
  },
  {
    store: 'completions',
    name: 'occurrence',
    path: ['value.habitId', 'value.scheduledDate'],
  },
  {
    store: 'habitRules',
    name: 'effective',
    path: ['value.habitId', 'value.from'],
  },
  {
    store: 'habitDayTotals',
    name: 'occurrence',
    path: ['value.habitId', 'value.date', 'value.epoch'],
  },
  { store: 'durationGoals', name: 'effective', path: 'value.from' },
];
export const taskIndex = { store: 'tasks', name: 'taskIds', path: 'ids' };

export const schema = {
  version,
  marker: protocol,
  stores: [...storeNames].sort().map((name) => ({
    name,
    keyPath: null,
    autoIncrement: false,
    indexes: [...uniqueIndexes, taskIndex]
      .filter((index) => index.store === name)
      .map((index) => ({
        name: index.name,
        keyPath: index.path,
        unique: true,
        multiEntry: index === taskIndex,
      })),
  })),
};

type HeadData = {
  workspace: Mixed['workspace'];
  exportedAt: Mixed['base']['exportedAt'];
  settings: Mixed['base']['settings'];
  habitOrder: Mixed['extensions']['habitOrder'];
  focusCycle: Mixed['extensions']['focusCycle'];
  focusCueSettings: Mixed['extensions']['focusCueSettings'];
};

export interface Witness {
  incarnation: string;
  generation: number;
  revision: number;
}
export interface Head extends Witness {
  protocol: typeof protocol;
  data: HeadData;
}
export interface Receipt {
  intent: string;
  witness: Witness;
}

export function modelFromCandidate(
  head: Head,
  read: (name: string) => readonly unknown[],
): Mixed {
  const {
    workspace,
    settings,
    exportedAt,
    habitOrder,
    focusCycle,
    focusCueSettings,
  } = head.data;
  const base = { format: 'doop-backup', version: 2, settings, exportedAt };
  const extensions = { habitOrder, focusCycle, focusCueSettings };
  for (const { scope, name } of collections)
    Object.assign(scope === 'base' ? base : extensions, { [name]: read(name) });
  const model: unknown = {
    format: 'doop-backup',
    version: 3,
    workspace,
    base,
    extensions,
  };
  assertMixed(model);
  return model;
}
