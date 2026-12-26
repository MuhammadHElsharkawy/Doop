import type { Task } from '../../src/app/core/domain/workspace-records';
import {
  fields,
  type Inputs,
  type Draft,
  decodeDraft,
  taskInputs,
  draftValues,
} from './draft';
import { storeDraft, type Snapshot } from './workspace';
import type { Command } from './operations';

export function attachDraftEditor(options: {
  form: HTMLFormElement;
  controls: Record<keyof Inputs, HTMLInputElement | HTMLSelectElement>;
  task: Task;
  snapshot: Snapshot;
  request: string;
  save: (command: Command, draft: string, focused?: string) => Promise<boolean>;
  alert: (error: unknown) => void;
}) {
  const { form, controls, task, snapshot, request, save, alert } = options;
  const baseline = taskInputs(task);
  const read = (): Inputs => ({
    title: controls.title.value,
    dueDate: controls.dueDate.value,
    priority: controls.priority.value,
    expectedSessions: controls.expectedSessions.value,
  });
  let expected = snapshot.draft;
  let existing = decodeDraft(expected);
  if (
    expected !== undefined &&
    (!existing ||
      existing.taskId !== task.id ||
      existing.createdAt !== task.createdAt ||
      existing.generation !== snapshot.head.generation)
  ) {
    const note = document.createElement('p');
    note.textContent =
      'The local draft slot belongs to another task or version. Manual save remains available.';
    form.prepend(note);
    return;
  }
  const announcement = document.createElement('p');
  announcement.setAttribute('aria-live', 'polite');
  announcement.setAttribute('aria-label', 'Task draft');
  form.prepend(announcement);
  let pending = Promise.resolve(true);
  let timer: number | undefined;
  let review = !!existing;
  let restored = false;
  let dirty = false;
  let saving = false;
  let applying: Promise<boolean> | undefined;
  let active = true;
  const editing = (enabled: boolean) => {
    for (const field of fields) controls[field].disabled = !enabled;
    const submit = form.querySelector<HTMLButtonElement>('button[type=submit]');
    if (submit) submit.disabled = !enabled;
  };
  function checkpoint(input: Inputs) {
    const next: Draft = {
      taskId: task.id,
      createdAt: task.createdAt,
      generation: snapshot.head.generation,
      baseline,
      input,
      revision: crypto.randomUUID(),
    };
    pending = pending.then(async () => {
      try {
        expected = await storeDraft(snapshot, request, expected, next);
        announcement.textContent = 'Task draft kept on this device.';
        return true;
      } catch (error) {
        announcement.textContent =
          'Draft could not be kept. Retry keeping draft.';
        alert(error);
        return false;
      }
    });
    return pending;
  }
  function apply(automatic = false): Promise<boolean> {
    applying ??= saveDraft(automatic).finally(() => {
      applying = undefined;
    });
    return applying;
  }
  async function saveDraft(automatic: boolean) {
    clearTimeout(timer);
    if (saving || review) return false;
    if (!dirty) return true;
    const input = read();
    const values = draftValues({ baseline, input }, task);
    if (!values) {
      if (await pending)
        announcement.textContent =
          'Task draft kept on this device. Review the draft fields before saving.';
      return false;
    }
    const focused = automatic ? document.activeElement?.id : undefined;
    saving = true;
    editing(false);
    try {
      const raw = await checkpoint(input);
      if (!raw || expected === undefined) return false;
      const saved = await save(
        { kind: 'edit-task', id: task.id, values },
        expected,
        focused,
      );
      if (saved) dirty = false;
      return saved;
    } finally {
      saving = false;
      editing(true);
    }
  }
  function retry() {
    if (dirty && !saving) void checkpoint(read());
  }
  function action(label: string, activate: () => void) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = label;
    button.onclick = activate;
    return button;
  }
  const retryButton = action('Retry keeping draft', retry);
  form.append(retryButton);
  if (existing) {
    editing(false);
    const choices = document.createElement('div');
    const comparison = document.createElement('p');
    comparison.dir = 'auto';
    comparison.textContent = fields
      .filter((field) => existing!.input[field] !== existing!.baseline[field])
      .map(
        (field) =>
          field +
          ' · current ' +
          (baseline[field] || 'empty') +
          ' · draft ' +
          (existing!.input[field] || 'empty'),
      )
      .join(' / ');
    choices.append(
      comparison,
      action('Restore for review', () => {
        if (!existing) return;
        try {
          draftValues(existing, task);
        } catch (error) {
          announcement.textContent =
            'A saved field changed in another client. Review the comparison before discarding this draft.';
          alert(error);
          return;
        }
        for (const field of fields)
          if (existing.input[field] !== existing.baseline[field])
            controls[field].value = existing.input[field];
        review = false;
        restored = true;
        dirty = true;
        editing(true);
        choices.remove();
        controls.title.focus();
        announcement.textContent =
          'Draft restored for review. Save task details to apply it.';
      }),
      action('Discard task draft', () => {
        void (async () => {
          try {
            expected = await storeDraft(snapshot, request, expected);
            review = false;
            existing = undefined;
            choices.remove();
            editing(true);
            controls.title.focus();
            announcement.textContent = 'Task draft discarded.';
          } catch (error) {
            alert(error);
          }
        })();
      }),
    );
    form.prepend(choices);
    announcement.textContent = 'A saved task draft is available for review.';
  }
  form.addEventListener('input', () => {
    if (review || saving) return;
    dirty = true;
    void checkpoint(read());
    clearTimeout(timer);
    if (!restored)
      timer = window.setTimeout(() => {
        if (active) void apply(true);
      }, 350);
  });
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    void apply();
  });
  return {
    async beforeClose() {
      clearTimeout(timer);
      if (applying) return applying;
      if (!(await pending)) return false;
      if (dirty && !restored && draftValues({ baseline, input: read() }, task))
        return apply();
      return true;
    },
    dispose() {
      active = false;
      clearTimeout(timer);
    },
  };
}
