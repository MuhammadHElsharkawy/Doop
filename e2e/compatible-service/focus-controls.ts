import {
  canExtendFocus,
  clockDisagrees,
  pendingBreakKind,
  remainingMs,
} from '../../src/app/features/focus/domain/focus-timer';
import { defaultFocusSettings } from '../../src/app/features/focus/domain/focus-settings';
import type { Task } from '../../src/app/core/domain/workspace-records';
import type { Head } from '../portable-v3/candidate-layout';
import {
  breakActive,
  focusedMs,
  timerCycle,
  type Runtime,
} from './focus-contract';
import type { Action, FocusIntent } from './focus-plan';
import { readFocus, writeFocus } from './focus-storage';

export function focusControls(
  request: string,
  options: {
    source: () => { head: Head; tasks: Task[] } | undefined;
    saved: () => void;
  },
) {
  const owner = crypto.randomUUID();
  const sample = () => ({ wall: Date.now(), monotonic: performance.now() });
  let anchor:
    (ReturnType<typeof sample> & { session: string; zone: string }) | undefined;
  let state: Awaited<ReturnType<typeof readFocus>> | undefined;
  let root: HTMLElement | undefined;
  let timer: HTMLElement | undefined;
  let status: HTMLElement | undefined;
  let notice = '';
  let problem = '';
  let pending:
    { intent: FocusIntent; sampled: ReturnType<typeof sample> } | undefined;
  let sending = false;
  let reading = false;
  let needsRefresh = false;
  let duration: number | undefined;
  let choice: string | undefined;
  const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
  const activeFor = (row?: Runtime) => row?.active ?? undefined;

  function delta(now: ReturnType<typeof sample>) {
    const active = activeFor(state?.runtime);
    if (active?.status !== 'running') return 0;
    if (
      !anchor ||
      anchor.session !== active.sessionId ||
      anchor.zone !== zone() ||
      clockDisagrees({ ...anchor, elapsedMs: 0 }, now)
    )
      return null;
    const span = Math.floor(now.monotonic - anchor.monotonic);
    return span >= 0 && span <= 60_000 ? span : null;
  }

  function updateReadout() {
    const active = activeFor(state?.runtime);
    if (!timer || !active) return;
    const elapsed =
      (active.timing?.elapsedAtAnchorMs ?? 0) +
      (state?.runtime?.owner === owner && !pending
        ? (delta(sample()) ?? 0)
        : 0);
    const value =
      active.type === 'stopwatch'
        ? active.accumulatedActiveMs +
          (active.status === 'running' ? elapsed : 0)
        : remainingMs(active, elapsed);
    const total = Math.floor(value / 1000);
    timer.textContent =
      Math.floor(total / 60) + ':' + String(total % 60).padStart(2, '0');
  }

  function paint() {
    if (!root?.isConnected) return;
    const src = options.source();
    const focus = root.querySelector(':focus')?.getAttribute('data-focus');
    const runtime = state?.runtime;
    const active = activeFor(runtime);
    const settings =
      state?.head.data.settings.workspace ?? defaultFocusSettings;
    const cycle = timerCycle(state?.head.data.focusCycle ?? null);
    const breakKind = pendingBreakKind(cycle, settings);
    root.replaceChildren();
    const title = document.createElement('h3');
    title.textContent = 'Live Focus';
    root.append(title);
    status = document.createElement('p');
    status.setAttribute('aria-live', 'polite');
    status.textContent =
      notice || (state ? 'Focus ready.' : 'Checking saved Focus state.');
    root.append(status);
    if (problem) {
      const failure = document.createElement('p');
      failure.setAttribute('role', 'alert');
      failure.textContent = problem;
      root.append(failure);
    }
    if (!state || !src) return;
    const count = document.createElement('p');
    count.textContent =
      'Completed in cycle: ' + (cycle?.completedFocusSessions ?? 0);
    root.append(count);

    function button(label: string, action: () => void, disabled = false) {
      const node = document.createElement('button');
      node.type = 'button';
      node.dataset['focus'] = label;
      node.textContent = label;
      node.disabled = disabled;
      node.onclick = action;
      root!.append(node);
    }
    function selectTask(label: string, selected: string | undefined) {
      const wrapper = document.createElement('label');
      wrapper.textContent = label + ' ';
      const select = document.createElement('select');
      select.setAttribute('aria-label', label);
      select.add(new Option('No task', ''));
      for (const task of src!.tasks.filter((row) => !row.deletedAt))
        select.add(new Option(task.title, task.id));
      select.value = selected ?? '';
      select.onchange = () => {
        choice = select.value;
      };
      wrapper.append(select);
      root!.append(wrapper);
      return select;
    }
    if (active) {
      const stateText = document.createElement('p');
      stateText.textContent =
        (active.type === 'timer'
          ? 'Pomodoro'
          : active.type === 'stopwatch'
            ? 'Stopwatch'
            : active.type === 'short-break'
              ? 'Short break'
              : 'Long break') +
        ' ' +
        active.status;
      root.append(stateText);
      timer = document.createElement('output');
      timer.setAttribute('role', 'timer');
      timer.setAttribute('aria-label', 'Focus time');
      timer.setAttribute('aria-live', 'off');
      root.append(timer);
      updateReadout();
      if (runtime?.uncertain) {
        const review = document.createElement('p');
        review.textContent =
          'Review the time we could verify. Unobserved time is excluded.';
        root.append(review);
        if (!breakActive(active)) {
          const verified = document.createElement('p');
          verified.textContent =
            'Verified Focus: ' +
            Math.floor(focusedMs(runtime.segments) / 1000) +
            ' seconds';
          root.append(verified);
        }
      }
      if (runtime?.owner !== owner) {
        button('Review saved Focus', () => run('transfer'), !!pending);
      } else {
        const running = active.status === 'running';
        const isBreak = breakActive(active);
        const select = selectTask(
          isBreak ? 'Next Focus task' : 'Active Focus task',
          choice ??
            (isBreak
              ? (runtime.queued ?? undefined)
              : (active.taskId ?? undefined)),
        );
        button(
          isBreak ? 'Queue task' : 'Assign task',
          () =>
            run(isBreak ? 'queue' : 'assign-task', { taskId: select.value }),
          !!pending,
        );
        button(
          running ? 'Pause' : 'Resume',
          () => run(running ? 'pause' : 'resume'),
          !!pending,
        );
        if (canExtendFocus(active))
          button('Add 5 minutes', () => run('extend'), !!pending);
        if (isBreak) button('Skip Break', () => run('skip-break'), !!pending);
        else if (running) button('Stop', () => run('stop'), !!pending);
        else {
          button(
            active.type === 'timer' ? 'Save Interrupted' : 'Save Stopwatch',
            () => run('save'),
            !!pending ||
              focusedMs(runtime.segments) <
                (active.type === 'stopwatch' ? 60_000 : 1000),
          );
          button(
            'Discard',
            () => {
              if (confirm('Discard the active session and its unsaved time?'))
                run('discard');
            },
            !!pending,
          );
        }
      }
    } else if (breakKind) {
      const label = document.createElement('p');
      label.textContent =
        (breakKind === 'long' ? 'Long' : 'Short') + ' break pending';
      root.append(label);
      const select = selectTask(
        'Next Focus task',
        choice ?? runtime?.queued ?? undefined,
      );
      button(
        'Queue task',
        () => run('queue', { taskId: select.value }),
        !!pending,
      );
      button('Start Break', () => run('start-break'), !!pending);
      button('Skip Break', () => run('skip-break'), !!pending);
    } else {
      const select = selectTask(
        'Focus task',
        choice ?? runtime?.queued ?? undefined,
      );
      const wrapper = document.createElement('label');
      wrapper.textContent = 'Pomodoro minutes ';
      const input = document.createElement('input');
      input.type = 'number';
      input.min = '5';
      input.max = '480';
      input.step = '5';
      input.value = String(duration ?? settings.focusDurationMinutes);
      input.onchange = () => {
        duration = input.valueAsNumber;
      };
      wrapper.append(input);
      root.append(wrapper);
      for (const preset of [25, 45, 60])
        button(
          preset + ' minutes',
          () => {
            input.value = String(preset);
            duration = preset;
            input.focus();
          },
          !!pending,
        );
      button(
        'Start Pomodoro',
        () =>
          run('start', { minutes: input.valueAsNumber, taskId: select.value }),
        !!pending,
      );
      button(
        'Start Stopwatch',
        () => run('start-stopwatch', { taskId: select.value }),
        !!pending,
      );
    }
    if (pending)
      button(
        'Retry Focus save',
        () => {
          void send();
        },
        sending,
      );
    else if (problem)
      button('Refresh Focus', () => {
        void refresh();
      });
    if (focus)
      Array.from(root.querySelectorAll<HTMLElement>('[data-focus]'))
        .find((node) => node.dataset['focus'] === focus)
        ?.focus();
  }

  function run(
    action: Action,
    selection: { taskId?: string; minutes?: number } = {},
  ) {
    if (pending || !state) return;
    const sampled = sample();
    pending = {
      sampled,
      intent: {
        ...selection,
        action,
        operation: crypto.randomUUID(),
        owner,
        wall: sampled.wall,
        delta: delta(sampled),
        expected: state.runtime?.revision ?? null,
        subject:
          action === 'transfer' && state.runtime?.active
            ? {
                session: state.runtime.active.sessionId,
                owner: state.runtime.owner,
              }
            : undefined,
      },
    };
    void send();
  }

  async function send() {
    if (sending || !pending || !state) return;
    sending = true;
    const attempt = pending;
    const prior = state.runtime;
    problem = '';
    if (attempt.intent.action !== 'checkpoint') paint();
    try {
      const result = await writeFocus(request, state.head, attempt.intent);
      const confirmed = result.portable
        ? await readFocus(request, result.head)
        : result;
      state = confirmed;
      pending = undefined;
      const active = activeFor(confirmed.runtime);
      anchor =
        active?.status === 'running' && confirmed.runtime?.owner === owner
          ? { ...attempt.sampled, session: active.sessionId, zone: zone() }
          : undefined;
      const checkpoint =
        attempt.intent.action === 'checkpoint' &&
        active?.sessionId === prior?.active?.sessionId &&
        active?.status === prior?.active?.status &&
        !result.portable;
      if (!checkpoint) {
        notice = result.runtime?.uncertain
          ? 'Review the time we could verify.'
          : result.portable && !active
            ? 'Focus result committed.'
            : 'Focus state saved.';
        choice = undefined;
        if (result.portable) options.saved();
        paint();
      }
    } catch (error) {
      problem = error instanceof Error ? error.message : 'Focus save failed.';
      if (
        error instanceof DOMException ||
        /quota|injected|acknowledge/i.test(problem)
      )
        notice = 'Focus save could not be confirmed. Retry the same operation.';
      else {
        pending = undefined;
        if (
          /changed in another tab|controlled in another tab|generation changed/i.test(
            problem,
          )
        )
          needsRefresh = true;
        notice = 'Focus action needs review.';
      }
      paint();
    } finally {
      sending = false;
      const retry = [...(root?.querySelectorAll('button') ?? [])].find(
        (node) => node.textContent === 'Retry Focus save',
      );
      if (retry) retry.disabled = false;
    }
  }

  async function refresh() {
    const src = options.source();
    if (!src || reading || sending || pending) return;
    reading = true;
    const before = state;
    try {
      const result = await readFocus(request, src.head);
      if (sending || pending || state !== before) return;
      if (
        !state ||
        result.runtime?.revision !== state.runtime?.revision ||
        result.head.revision !== state.head.revision
      ) {
        if (
          result.runtime?.owner !== owner ||
          result.runtime?.active?.timing?.revision !==
            state?.runtime?.active?.timing?.revision
        )
          anchor = undefined;
        needsRefresh = false;
        state = result;
        problem = '';
        paint();
      }
    } catch (error) {
      problem =
        error instanceof Error ? error.message : 'Focus evidence unavailable.';
      paint();
    } finally {
      reading = false;
    }
  }

  window.setInterval(() => {
    if (
      !needsRefresh &&
      state?.runtime?.owner === owner &&
      state.runtime.active?.status === 'running' &&
      anchor &&
      !pending
    ) {
      const elapsed = delta(sample());
      if (
        elapsed === null ||
        elapsed >= 5000 ||
        (state.runtime.active.type !== 'stopwatch' &&
          remainingMs(
            state.runtime.active,
            (state.runtime.active.timing?.elapsedAtAnchorMs ?? 0) + elapsed,
          ) === 0)
      )
        run('checkpoint');
    } else if (root?.isConnected || needsRefresh) void refresh();
    updateReadout();
  }, 500);
  return {
    mount(container: HTMLElement) {
      root = container;
      paint();
      void refresh();
    },
    selectTask(id: string) {
      choice = id;
      if (state?.runtime?.active)
        run(breakActive(state.runtime.active) ? 'queue' : 'assign-task', {
          taskId: id,
        });
      else if (state?.head.data.focusCycle?.pendingBreak)
        run('queue', { taskId: id });
    },
  };
}
