export const taskDraftPrefix = 'draft:task:';
export const taskTitleDraftPrefix = taskDraftPrefix + 'title:';

export function taskDraftRange(prefix = taskDraftPrefix): IDBKeyRange {
  // Each supported prefix ends in a colon.
  return IDBKeyRange.bound(prefix, prefix.slice(0, -1) + ';', false, true);
}
