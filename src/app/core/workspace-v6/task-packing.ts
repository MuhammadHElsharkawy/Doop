import { serializeBackupValue } from '../persistence/backup';
import { recordBytes } from './legacy-reader';
import type { Mixed } from './mixed-contract';

type Task = Mixed['base']['tasks'][number];
const maxRows = 128;
type TaskRow = { ids: string[]; value: Task };
type TaskPage = { ids: string[]; values: Task[] };

// The candidate stores bulk-recovered tasks in bounded pages. Logical task IDs
// remain unique through the native multiEntry index and through workspace validation.
export function* taskWrites(
  tasks: Task[],
): Generator<[IDBValidKey, TaskRow | TaskPage]> {
  if (tasks.length < maxRows) {
    for (const value of tasks) yield [value.id, { ids: [value.id], value }];
    return;
  }
  let values: Task[] = [];
  let bytes = 0;
  let page = 0;
  for (const task of tasks) {
    const size = new Blob([serializeBackupValue(task)]).size;
    if (
      values.length &&
      (values.length === maxRows || bytes + size > recordBytes)
    ) {
      yield [[page++], { ids: values.map((row) => row.id), values }];
      values = [];
      bytes = 0;
    }
    if (size > recordBytes) {
      yield [task.id, { ids: [task.id], value: task }];
      continue;
    }
    values.push(task);
    bytes += size;
  }
  if (values.length)
    yield [[page], { ids: values.map((row) => row.id), values }];
}

export function readTasks(rows: (TaskRow | TaskPage)[]): Task[] {
  return rows.flatMap((row) => {
    const values = 'values' in row ? row.values : [row.value];
    if (
      !Array.isArray(row.ids) ||
      !Array.isArray(values) ||
      !values.length ||
      values.length > maxRows ||
      row.ids.length !== values.length ||
      values.some((task, index) => task?.id !== row.ids[index])
    )
      throw new Error('Invalid task storage page');
    return values;
  });
}
