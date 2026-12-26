import { toIsoInstant } from '../../src/app/core/clock/local-date';
import {
  transitionTimer,
  localZone,
  minStopwatchMs,
  type TimerCommand,
} from '../../src/app/features/focus/domain/focus-timer';
import {
  defaultFocusSettings,
  validFocusMinutes,
} from '../../src/app/features/focus/domain/focus-settings';
import { recordValidators } from '../../src/app/core/persistence/record-validation';
import type {
  FocusSession,
  Task,
  WorkspaceSettings,
} from '../../src/app/core/domain/workspace-records';
import type { Head } from '../portable-v3/candidate-layout';
import type { Mixed } from '../read-only-recovery/mixed-contract';
import {
  appendSpans,
  breakActive,
  focusedMs,
  timerCycle,
  type Runtime,
  type Segment,
} from './focus-contract';

export type Action = TimerCommand['type'] | 'transfer' | 'queue' | 'stop';
export type FocusIntent = {
  operation: string;
  owner: string;
  action: Action;
  taskId?: string;
  minutes?: number;
  wall: number;
  delta: number | null;
  expected: string | null;
  subject?: { session: string; owner: string };
};

function wholeSeconds(segments: Segment[], target: number): Segment[] {
  let remaining = target;
  return segments.flatMap((span) => {
    const take = Math.min(span.focusedMs, remaining);
    remaining -= take;
    if (!take) return [];
    if (take === span.focusedMs) return [span];
    return [
      {
        ...span,
        focusedMs: take,
        until: toIsoInstant(new Date(Date.parse(span.from) + take)),
      },
    ];
  });
}

export function planFocus(
  head: Head,
  previous: Runtime | undefined,
  intent: FocusIntent,
  task: Task | undefined,
) {
  const { action, wall, delta, operation, owner } = intent;
  const active = previous?.active ?? undefined;
  const transfer = action === 'transfer';
  if (
    action === 'resume' &&
    active?.timing?.pausedAt &&
    wall < Date.parse(active.timing.pausedAt)
  )
    throw new Error(
      'The clock is earlier than the verified checkpoint. Review the time before resuming.',
    );
  if (transfer) {
    if (
      !active ||
      previous?.owner !== intent.subject?.owner ||
      active.sessionId !== intent.subject?.session
    )
      throw new Error('Focus changed in another tab. Refresh Focus.');
  } else if ((previous?.revision ?? null) !== intent.expected) {
    throw new Error('Focus changed in another tab. Refresh Focus.');
  }
  if (active && previous?.owner !== owner && !transfer)
    throw new Error('This timer is controlled in another tab.');
  if (transfer && !active)
    throw new Error('There is no active session to review.');
  let queued = previous?.queued ?? null;
  let uncertain = previous?.uncertain ?? false;
  let segments = previous?.segments ?? [];
  let settings: WorkspaceSettings =
    head.data.settings.workspace ?? defaultFocusSettings;
  if (intent.minutes !== undefined) {
    if (action !== 'start' || !validFocusMinutes(intent.minutes))
      throw new Error('Choose 5 to 480 minutes in five-minute steps.');
    settings = { ...settings, focusDurationMinutes: intent.minutes };
  }
  const cycle = timerCycle(head.data.focusCycle);
  let elapsed = active?.timing?.elapsedAtAnchorMs ?? 0;
  let command: TimerCommand['type'] =
    action === 'stop'
      ? 'pause'
      : action === 'queue' || transfer
        ? 'checkpoint'
        : action;
  const detached =
    active?.taskId &&
    action !== 'assign-task' &&
    !breakActive(active) &&
    task?.id !== active.taskId
      ? { ...active, taskId: null, taskTitleSnapshot: null }
      : active;

  if (action === 'queue' && detached && !breakActive(detached))
    throw new Error('Change the active association using Assign task.');
  if (action === 'queue') queued = task?.id ?? null;

  if (detached?.status === 'running') {
    if (
      transfer ||
      delta === null ||
      !Number.isSafeInteger(delta) ||
      delta < 0 ||
      delta > 60_000
    ) {
      command = 'pause';
      uncertain = true;
    } else {
      const room =
        detached.plannedDurationMs === null
          ? delta
          : Math.max(
              0,
              detached.plannedDurationMs -
                detached.accumulatedActiveMs -
                elapsed,
            );
      const advance = Math.min(room, delta);
      const from = Date.parse(detached.resumedAt!) + elapsed;
      if (!breakActive(detached))
        segments = appendSpans(segments, from, from + advance);
      elapsed += advance;
    }
  }
  const change = transitionTimer(
    detached,
    {
      type: command,
      sessionId: detached?.sessionId ?? operation,
    },
    {
      wall,
      elapsedMs: elapsed,
      zone: localZone(wall),
      observedCompletion: !uncertain,
      revision: operation,
    },
    {
      settings,
      cycle,
      task: task
        ? { taskId: task.id, taskTitleSnapshot: task.title }
        : undefined,
    },
  );
  if (!change && action !== 'queue' && !transfer)
    throw new Error('This Focus action is unavailable in the current state.');
  if (command === 'resume') uncertain = false;
  if (!detached && change?.active && !breakActive(change.active)) queued = null;
  const nextActive = change ? change.active : (detached ?? null);
  let session: FocusSession | undefined = change?.completion;
  let evidence: Mixed['extensions']['focusEvidence'][number] | undefined;
  if (session) {
    const precise = focusedMs(segments);
    const rounded = Math.floor(precise / 1000) * 1000;
    if (
      (session.type === 'stopwatch' && rounded < minStopwatchMs) ||
      rounded === 0
    )
      throw new Error(
        'There is too little verified time to save. Resume or discard explicitly.',
      );
    if (
      session.type === 'timer' &&
      session.status === 'completed' &&
      precise !== session.actualDurationSeconds * 1000
    )
      throw new Error('Verified Focus intervals do not match completion.');
    session = { ...session, actualDurationSeconds: rounded / 1000 };
    if (!recordValidators.sessions(session))
      throw new Error('Invalid Focus result.');
    evidence = {
      sessionId: session.id,
      revision: head.data.workspace.sourceRevision + 1,
      kind:
        session.status === 'partial' ? 'verified/checkpoint' : 'verified/live',
      segments: wholeSeconds(segments, rounded),
    };
  }
  const next: Runtime = {
    version: 1,
    incarnation: head.incarnation,
    generation: head.generation,
    revision: operation,
    owner,
    active: nextActive,
    segments: nextActive && !breakActive(nextActive) ? segments : [],
    queued,
    uncertain: !!nextActive && uncertain,
  };
  const nextCycle = change?.cycle && {
    completedFocusSessions: change.cycle.completedFocusSessions,
    pendingBreak: change.cycle.pendingBreak,
  };
  return { next, session, evidence, cycle: nextCycle };
}
