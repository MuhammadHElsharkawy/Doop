import { attachDraftEditor } from './draft-editor';
import { focusControls } from './focus-controls';
import { focusRollup } from './focus-report';
import { defaultFocusSettings } from '../../src/app/features/focus/domain/focus-settings';
import { isLocalDate, toLocalDate } from '../../src/app/core/clock/local-date';
import {
  habitActivityOn,
  scheduleOn,
  weekdayOf,
} from '../../src/app/core/domain/habit-history';
import type {
  HabitSchedule,
  Task,
} from '../../src/app/core/domain/workspace-records';
import {
  buildProgress,
  reportPeriod,
} from '../../src/app/features/progress/domain/progress-report';
import { RecoveryFailure } from '../pinned-fallback/read-only';
import {
  habitRestricted,
  taskStateRestricted,
  type Command,
} from './operations';
import { commit, exportCopy, load, type Snapshot } from './workspace';

if (
  !/^http:\/\/127\.0\.0\.1:\d+$/.test(location.origin) ||
  !/^\/compatible\/[a-f0-9]{64}\/$/.test(location.pathname)
)
  throw new Error('Compatibility service requires an isolated staging origin.');

const names = [
  'Overview',
  'Tasks',
  'Habits',
  'Focus',
  'Progress',
  'Settings',
] as const;
type Destination = (typeof names)[number];
const get = <T extends HTMLElement>(id: string) =>
  document.getElementById(id) as T;
const status = get('status');
const error = get('error');
const nav = get('destinations');
const view = get('view');
const saveRetry = get<HTMLButtonElement>('retry');
const exportButton = get<HTMLButtonElement>('export');
const cancelButton = get<HTMLButtonElement>('cancel');
const download = get<HTMLAnchorElement>('download');
const request = new URL(location.href).searchParams.get('request');
let source: Snapshot | undefined;
let route: Destination = 'Overview';
let taskId: string | undefined;
let habitDate = toLocalDate(new Date());
let busy = false;
let editorDraft: ReturnType<typeof attachDraftEditor>;
let retry:
  | { source: Snapshot; command: Command; operation: string; draft?: string }
  | undefined;
let exporting: AbortController | undefined;
let fileURL: string | undefined;
const navButtons = new Map<Destination, HTMLButtonElement>();
const focus = request
  ? focusControls(request, {
      source: () =>
        source && { head: source.head, tasks: source.model.base.tasks },
      saved: () => {
        focusChanged = true;
        if (route === 'Focus' || route === 'Progress') void refresh();
      },
    })
  : undefined;
let focusChanged = false;

function element<K extends keyof HTMLElementTagNameMap>(tag: K, value = '') {
  const node = document.createElement(tag);
  node.textContent = value;
  return node;
}
function button(
  parent: HTMLElement,
  label: string,
  action: () => void,
  disabled = false,
) {
  const node = element('button', label);
  node.type = 'button';
  node.disabled = disabled;
  node.onclick = action;
  parent.append(node);
  return node;
}
function field(form: HTMLElement, label: string, control: HTMLElement) {
  const wrapper = element('label', label + ' ');
  wrapper.append(control);
  form.append(wrapper, element('br'));
}
function option(value: string, text = value) {
  const item = element('option', text);
  item.value = value;
  return item;
}
function submit(
  parent: HTMLElement,
  label: string,
  click: () => Command | undefined,
) {
  const node = element('button', label);
  node.type = 'submit';
  parent.append(node);
  parent.addEventListener('submit', (event) => {
    event.preventDefault();
    const command = click();
    if (command) begin(command);
  });
}
function invalidateExport() {
  if (fileURL) URL.revokeObjectURL(fileURL);
  fileURL = undefined;
  download.hidden = true;
  download.removeAttribute('href');
}
function message(failure: unknown) {
  if (failure instanceof RecoveryFailure) {
    if (failure.code === 'version')
      return 'This database version is unsupported.';
    if (failure.code === 'data' || failure.code === 'local')
      return 'This workspace contains unsupported records or recovery evidence.';
    if (failure.code === 'marker' || failure.code === 'layout')
      return 'The committed workspace marker or layout could not be verified.';
    if (failure.code === 'missing') return 'No existing workspace was found.';
  }
  return failure instanceof Error
    ? failure.message
    : 'Storage operation was refused.';
}
async function refresh() {
  if (busy) return;
  busy = true;
  exportButton.disabled = true;
  error.textContent = '';
  invalidateExport();
  try {
    if (!request)
      throw new Error('A committed migration request ID is required.');
    source = await load(request);
    focusChanged = false;
    retry = undefined;
    saveRetry.hidden = true;
    status.textContent =
      'Committed version 6 workspace verified. Restricted service.';
    render();
  } catch (failure) {
    source = undefined;
    view.hidden = nav.hidden = exportButton.disabled = true;
    status.textContent = 'Workspace unavailable.';
    error.textContent = message(failure);
  } finally {
    busy = false;
    exportButton.disabled = !source || !!exporting;
  }
}

function begin(command: Command) {
  if (!source || busy) return;
  retry = { source, command, operation: crypto.randomUUID() };
  void save();
}
async function save(focused?: string) {
  if (!request || !retry || busy) return false;
  busy = true;
  exportButton.disabled = true;
  error.textContent = '';
  invalidateExport();
  status.textContent = 'Saving workspace change.';
  try {
    await commit(
      retry.source,
      request,
      retry.operation,
      retry.command,
      retry.draft,
    );
    source = await load(request);
    focusChanged = false;
    retry = undefined;
    saveRetry.hidden = true;
    render();
    status.textContent = 'Workspace change saved.';
    if (focused) document.getElementById(focused)?.focus();
    return true;
  } catch (failure) {
    error.textContent = message(failure);
    status.textContent = 'Save could not be confirmed. Refresh or retry.';
    saveRetry.hidden = false;
    return false;
  } finally {
    busy = false;
    exportButton.disabled = !source || !!exporting;
  }
}

function editor(container: HTMLElement, value?: Task) {
  const form = element('form');
  const title = element('input');
  title.required = true;
  title.value = value?.title ?? '';
  const due = element('input');
  due.type = 'date';
  due.value = value?.dueDate ?? '';
  const priority = element('select');
  priority.append(...['low', 'medium', 'high'].map((name) => option(name)));
  priority.value = value?.priority ?? 'medium';
  const estimate = element('input');
  estimate.type = 'number';
  estimate.min = '1';
  estimate.step = '1';
  estimate.value = String(value?.expectedSessions ?? '');
  field(form, 'Task title', title);
  field(form, 'Due date', due);
  field(form, 'Priority', priority);
  field(form, 'Expected Focus Sessions', estimate);
  if (value && source && request) {
    title.id = 'draft-title';
    due.id = 'draft-due-date';
    priority.id = 'draft-priority';
    estimate.id = 'draft-estimate';
    const action = element('button', 'Save task details');
    action.type = 'submit';
    form.append(action);
    editorDraft = attachDraftEditor({
      form,
      controls: { title, dueDate: due, priority, expectedSessions: estimate },
      task: value,
      request,
      snapshot: source,
      save: (command, draft, focused) => {
        if (!source || busy) return Promise.resolve(false);
        retry = { source, command, operation: crypto.randomUUID(), draft };
        return save(focused);
      },
      alert: (failure) => {
        error.textContent = message(failure);
      },
    });
    if (editorDraft) {
      container.append(form);
      return;
    }
    action.remove();
  }
  submit(form, value ? 'Save task details' : 'Create task', () => {
    if (due.value && !isLocalDate(due.value)) return;
    const values = {
      title: title.value,
      dueDate: isLocalDate(due.value) ? due.value : null,
      priority: priority.value as Task['priority'],
      expectedSessions: estimate.value ? estimate.valueAsNumber : null,
    };
    return value
      ? { kind: 'edit-task', id: value.id, values }
      : { kind: 'create-task', values };
  });
  container.append(form);
}

function renderTasks(snapshot: Snapshot) {
  const { model } = snapshot;
  const records = model.base.tasks;
  const selected = records.find((row) => row.id === taskId);
  if (selected) {
    button(view, 'Back to task list', () => {
      void navigate('Tasks');
    });
    view.append(element('h3', selected.title));
    if (selected.deletedAt) {
      button(
        view,
        'Undo deletion',
        () => begin({ kind: 'task-state', id: selected.id, action: 'undo' }),
        taskStateRestricted(model, selected.id),
      );
    } else {
      editor(view, selected);
      button(view, 'Focus on this task', () => {
        focus?.selectTask(selected.id);
        void navigate('Focus');
      });
      const blocked = taskStateRestricted(model, selected.id);
      const action = selected.status === 'completed' ? 'reopen' : 'complete';
      button(
        view,
        action === 'complete' ? 'Complete task' : 'Reopen task',
        () => begin({ kind: 'task-state', id: selected.id, action }),
        blocked,
      );
      button(
        view,
        'Delete task',
        () => {
          if (confirm('Soft-delete this task?'))
            begin({ kind: 'task-state', id: selected.id, action: 'delete' });
        },
        blocked,
      );
      if (blocked)
        view.append(
          element(
            'p',
            'Lifecycle controls require support for saved manual order or completion history.',
          ),
        );
    }
    view.append(
      element('p', 'Advanced task fields are read-only in this release.'),
    );
    return;
  }
  if (model.extensions.taskOrders.length)
    view.append(
      element(
        'p',
        'Task creation is unavailable while manual order is stored.',
      ),
    );
  else {
    view.append(element('h3', 'New task'));
    editor(view);
  }
  const filter = element('input');
  const list = element('ul');
  field(view, 'Search tasks', filter);
  view.append(list);
  function draw() {
    const matches = records.filter((row) =>
      row.title.toLowerCase().includes(filter.value.toLowerCase()),
    );
    list.replaceChildren();
    for (const row of matches.slice(0, 100)) {
      const entry = element('li');
      button(entry, row.title, () => {
        taskId = row.id;
        render();
      });
      entry.append(
        document.createTextNode(row.deletedAt ? ' Deleted' : ' ' + row.status),
      );
      list.append(entry);
    }
    if (matches.length > 100)
      list.append(element('li', 'Refine the search to show more matches.'));
  }
  filter.oninput = draw;
  draw();
}

function renderHabits(snapshot: Snapshot) {
  const model = snapshot.model;
  if (!model.extensions.habitOrder) {
    const form = element('form');
    const name = element('input');
    name.required = true;
    field(form, 'Habit name', name);
    const days = element('fieldset');
    days.append(element('legend', 'Scheduled weekdays'));
    const options = [
      'Sunday',
      'Monday',
      'Tuesday',
      'Wednesday',
      'Thursday',
      'Friday',
      'Saturday',
    ].map((label) => {
      const control = element('input');
      control.type = 'checkbox';
      control.checked = true;
      field(days, label, control);
      return control;
    });
    form.append(days);
    submit(form, 'Create binary habit', () => ({
      kind: 'create-habit',
      name: name.value,
      days: options.flatMap((value, index) =>
        value.checked ? [index] : [],
      ) as HabitSchedule['weekdays'],
    }));
    view.append(form);
  } else
    view.append(
      element(
        'p',
        'Habit creation is unavailable while habit order is stored.',
      ),
    );
  const date = element('input');
  date.type = 'date';
  date.value = habitDate;
  date.oninput = date.onchange = () => {
    if (!isLocalDate(date.value) || date.value === habitDate) return;
    habitDate = date.value;
    drawHabits();
  };
  field(view, 'Occurrence date', date);
  const list = element('ul');
  view.append(
    list,
    element(
      'p',
      'Habit deletion, schedule editing and streaks are unavailable here.',
    ),
  );
  function drawHabits() {
    list.replaceChildren();
    for (const habit of model.base.habits.filter((row) => !row.deletedAt)) {
      const item = element('li', habit.name + ' ');
      if (habitRestricted(model, habit.id))
        item.append(element('span', 'Extended habit. Read-only.'));
      else {
        const schedule = scheduleOn(
          model.base.schedules.filter((row) => row.habitId === habit.id),
          habitDate,
        );
        const eligible =
          habitDate <= toLocalDate(new Date()) &&
          habit.status === 'active' &&
          habitActivityOn(habit, habitDate) === 'active' &&
          schedule?.weekdays.includes(weekdayOf(habitDate));
        const done = model.base.completions.some(
          (row) => row.habitId === habit.id && row.scheduledDate === habitDate,
        );
        item.append(
          element(
            'span',
            done
              ? 'Completed'
              : eligible
                ? 'Scheduled'
                : 'Unavailable for this date',
          ),
        );
        const archived = habit.status === 'archived';
        button(item, (archived ? 'Restore ' : 'Archive ') + habit.name, () =>
          begin({ kind: 'habit-archive', id: habit.id, archived: !archived }),
        );
        button(
          item,
          (done ? 'Undo ' : 'Complete ') + habit.name,
          () =>
            begin({
              kind: 'habit-occurrence',
              id: habit.id,
              date: habitDate,
              done: !done,
            }),
          !eligible,
        );
      }
      list.append(item);
    }
  }
  drawHabits();
}

function renderFocus(snapshot: Snapshot) {
  const { base, extensions } = snapshot.model;
  const panel = element('section');
  panel.setAttribute('aria-label', 'Live Focus');
  view.append(panel);
  focus?.mount(panel);
  for (const session of base.sessions
    .filter(
      (row) =>
        !extensions.focusTombstones.some((item) => item.sessionId === row.id),
    )
    .slice(0, 100)) {
    const form = element('form');
    form.append(
      element('h3', session.type + ' · ' + session.completionLocalDate),
    );
    form.append(
      element(
        'p',
        'Recorded duration ' +
          session.actualDurationSeconds +
          ' seconds · ' +
          session.status,
      ),
    );
    const select = element('select');
    select.append(option('', 'No linked task'));
    for (const row of base.tasks.filter((task) => !task.deletedAt))
      select.append(option(row.id, row.title));
    if (
      session.taskId &&
      !base.tasks.some((task) => task.id === session.taskId && !task.deletedAt)
    )
      select.append(
        option(
          session.taskId,
          session.taskTitleSnapshot ?? 'Unavailable saved task',
        ),
      );
    select.value = session.taskId ?? '';
    field(form, 'Linked task', select);
    submit(form, 'Save Focus association', () => ({
      kind: 'focus-task',
      id: session.id,
      taskId: select.value || null,
    }));
    view.append(form);
  }
}

function renderProgress(snapshot: Snapshot) {
  const { base, extensions } = snapshot.model;
  const today = toLocalDate(new Date());
  const range = reportPeriod(
    'week',
    today,
    '',
    '',
    base.settings.workspace?.weekStartsOn ?? 6,
  ) ?? { from: today, through: today };
  const start = element('input');
  const end = element('input');
  start.type = end.type = 'date';
  start.value = range.from;
  end.value = range.through;
  const summary = element('div');
  field(view, 'From', start);
  field(view, 'Through', end);
  view.append(summary);
  function draw() {
    const from = start.value;
    const through = end.value;
    summary.replaceChildren();
    if (!isLocalDate(from) || !isLocalDate(through) || through < from) {
      summary.append(element('p', 'Choose a valid date range.'));
      return;
    }
    const out = buildProgress(base, { from, through }, today);
    const timing = focusRollup(snapshot.model, from, through);
    const table = element('table');
    table.append(element('caption', 'Progress for the selected dates'));
    for (const [label, value] of [
      [
        'Retained task completions',
        extensions.taskCompletionEvents.length
          ? 'Unavailable with extended task history'
          : String(out.tasksCompleted),
      ],
      [
        'Habit Consistency',
        extensions.habitRules.length || extensions.habitHistoryEpochs.length
          ? 'Unavailable with extended habits'
          : out.habitRate === null
            ? 'No eligible observations'
            : Math.round(out.habitRate * 100) + '%',
      ],
      ['Verified Focus seconds', String(timing.seconds)],
      ['Completed Pomodoros', String(timing.pomodoros)],
    ]) {
      const row = element('tr');
      const header = element('th', label);
      header.scope = 'row';
      row.append(header, element('td', value));
      table.append(row);
    }
    summary.append(table);
  }
  start.onchange = end.onchange = draw;
  draw();
}

function renderSettings(snapshot: Snapshot) {
  const form = element('form');
  const settings = snapshot.model.base.settings;
  const appearance = element('select');
  appearance.append(...['system', 'light', 'dark'].map((name) => option(name)));
  appearance.value = settings.preferences.appearance;
  const week = element('select');
  for (const [value, name] of [
    ['0', 'Sunday'],
    ['1', 'Monday'],
    ['6', 'Saturday'],
  ])
    week.append(option(value, name));
  week.value = String(settings.workspace?.weekStartsOn ?? 6);
  field(form, 'Appearance', appearance);
  field(form, 'Week starts on', week);
  const current = settings.workspace ?? defaultFocusSettings;
  const number = (
    label: string,
    value: number,
    min: number,
    max: number,
    step = 1,
  ) => {
    const input = element('input');
    input.type = 'number';
    input.required = true;
    input.min = String(min);
    input.max = String(max);
    input.step = String(step);
    input.value = String(value);
    field(form, label, input);
    return input;
  };
  const duration = number(
    'Default Pomodoro minutes',
    current.focusDurationMinutes,
    5,
    480,
    5,
  );
  const short = number(
    'Short break minutes',
    current.shortBreakDurationMinutes,
    1,
    60,
  );
  const long = number(
    'Long break minutes',
    current.longBreakDurationMinutes,
    1,
    120,
  );
  const interval = number(
    'Pomodoros per long break',
    current.focusSessionsBeforeLongBreak,
    1,
    12,
  );
  const transition = element('select');
  transition.append(
    option('manual', 'Manual'),
    option('automatic', 'Automatic'),
  );
  transition.value = current.breakTransition;
  field(form, 'Break transition', transition);
  submit(form, 'Save Settings', () => ({
    kind: 'settings',
    appearance: appearance.value as 'system' | 'light' | 'dark',
    weekStart: Number(week.value) as 0 | 1 | 6,
    focus: {
      focusDurationMinutes: duration.valueAsNumber,
      shortBreakDurationMinutes: short.valueAsNumber,
      longBreakDurationMinutes: long.valueAsNumber,
      focusSessionsBeforeLongBreak: interval.valueAsNumber,
      breakTransition: transition.value as 'manual' | 'automatic',
    },
  }));
  view.append(
    form,
    element('p', 'Restore, reset and language settings are unavailable here.'),
  );
}

function render() {
  if (!source) return;
  nav.hidden = view.hidden = exportButton.disabled = false;
  document.documentElement.style.colorScheme =
    source.model.base.settings.preferences.appearance === 'system'
      ? 'light dark'
      : source.model.base.settings.preferences.appearance;
  for (const [name, item] of navButtons) {
    if (name === route) item.setAttribute('aria-current', 'page');
    else item.removeAttribute('aria-current');
  }
  const title = element('h2', route);
  title.id = 'view-title';
  editorDraft?.dispose();
  editorDraft = undefined;
  view.replaceChildren(title);
  if (route === 'Tasks') renderTasks(source);
  else if (route === 'Habits') renderHabits(source);
  else if (route === 'Focus') renderFocus(source);
  else if (route === 'Progress') renderProgress(source);
  else if (route === 'Settings') renderSettings(source);
  else {
    const tasks = source.model.base.tasks.filter((row) => !row.deletedAt);
    view.append(
      element(
        'p',
        tasks.filter((row) => row.status === 'pending').length + ' open tasks',
      ),
    );
    view.append(
      element(
        'p',
        source.model.base.habits.filter(
          (row) => !row.deletedAt && row.status === 'active',
        ).length + ' active habits',
      ),
    );
    for (const task of tasks
      .filter((row) => row.status === 'pending')
      .slice(0, 5))
      button(view, task.title, () => {
        route = 'Tasks';
        taskId = task.id;
        render();
      });
  }
}
async function navigate(next: Destination) {
  if (editorDraft && !(await editorDraft.beforeClose())) return;
  if (busy) return;
  route = next;
  taskId = undefined;
  if (focusChanged && (route === 'Focus' || route === 'Progress'))
    await refresh();
  else render();
}
for (const name of names)
  navButtons.set(
    name,
    button(nav, name, () => {
      void navigate(name);
    }),
  );
get<HTMLButtonElement>('refresh').onclick = refresh;
saveRetry.onclick = () => {
  void save();
};
cancelButton.onclick = () => exporting?.abort();
exportButton.onclick = async () => {
  if (!source || exporting || busy) return;
  invalidateExport();
  const controller = new AbortController();
  exporting = controller;
  cancelButton.hidden = false;
  exportButton.disabled = true;
  error.textContent = '';
  status.textContent = 'Validating Backup v3.';
  try {
    const file = await exportCopy(source, controller.signal);
    controller.signal.throwIfAborted();
    fileURL = URL.createObjectURL(file);
    download.href = fileURL;
    download.hidden = false;
    status.textContent = 'Verified Backup v3 ready.';
  } catch (failure) {
    status.textContent = controller.signal.aborted
      ? 'Export cancelled.'
      : 'Export unavailable.';
    if (!controller.signal.aborted) error.textContent = message(failure);
  } finally {
    cancelButton.hidden = true;
    exportButton.disabled = !source;
    exporting = undefined;
  }
};
addEventListener('pagehide', () => {
  exporting?.abort();
  invalidateExport();
});
void refresh();
