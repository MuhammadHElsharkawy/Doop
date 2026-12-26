import {
  computed,
  DestroyRef,
  DOCUMENT,
  effect,
  inject,
  Injectable,
  signal,
  untracked,
} from '@angular/core';
import type {
  ActiveSession,
  FocusSession,
  WorkspaceSettings,
} from '../../../core/domain/workspace-records';
import { createRecordId } from '../../../core/domain/record-id';
import { FocusHistoryService } from '../../../core/persistence/focus-history.service';
import { PersistenceService } from '../../../core/persistence/persistence.service';
import {
  InvalidActiveSessionError,
  InvalidRecordError,
} from '../../../core/persistence/record-validation';
import {
  sameFocusRevision,
  UnavailableFocusTaskError,
  type FocusCuePreferences,
} from '../../../core/persistence/workspace.repository';
import { defaultFocusCues, FocusCuesService } from './focus-cues.service';
import {
  pendingBreakKind,
  clockDisagrees,
  elapsedSinceResume,
  elapsedActiveMs,
  focusDurationMs,
  localZone,
  recoveryAnchor,
  remainingMs,
  transitionTimer,
  type ClockSample,
  type RunningAnchor,
  type TimerCommand,
  type TimerInput,
} from '../domain/focus-timer';
import { defaultFocusSettings } from '../domain/focus-settings';

interface FocusWitness {
  request: string;
  session: string;
  revision: string;
  generation: number;
}

@Injectable({ providedIn: 'root' })
export class FocusTimerService {
  private readonly persistence = inject(PersistenceService);
  private readonly repository = this.persistence.repositories;
  private readonly history = inject(FocusHistoryService);
  private readonly document = inject(DOCUMENT);
  private readonly signals = inject(FocusCuesService);
  private readonly snapshot = signal<Awaited<
    ReturnType<typeof this.repository.focusSnapshot>
  > | null>(null);
  private readonly remaining = signal(focusDurationMs);
  private readonly working = signal(false);
  private readonly failure = signal<(() => Promise<void>) | null>(null);
  private readonly loadError = signal<
    'invalid' | 'invalid-record' | 'unavailable' | null
  >(null);
  private readonly conflict = signal(false);
  private readonly replacementConflict = signal(false);
  private readonly unavailableTask = signal(false);
  private readonly outcome = signal<
    'completed' | 'partial' | 'stopwatch' | null
  >(null);
  readonly lastOutcome = this.outcome.asReadonly();
  readonly queuedTask = computed(() => this.snapshot()?.queuedTask ?? '');
  readonly cues = computed(() => this.snapshot()?.cues ?? defaultFocusCues);
  private readonly failedAction = signal<TimerCommand['type'] | null>(null);
  private anchor?: RunningAnchor;
  private observedAt?: number;
  private lastSample?: ClockSample;
  private unverifiedRevision?: string;
  private readonly witnessed = signal(false);
  private witnessRequest?: { id: string; at: number };
  private reading?: Promise<void>;
  private writeGeneration = 0;
  private syncQueued = false;
  private lastRead = -Infinity;
  private readonly channel =
    typeof BroadcastChannel === 'undefined'
      ? undefined
      : this.persistence.workspaceChannel('focus');

  readonly busy = this.working.asReadonly();
  readonly ready = computed(
    () => this.snapshot() !== null && this.loadError() === null,
  );
  readonly hasError = computed(() => this.failure() !== null);
  readonly resumeFailed = computed(
    () => this.hasError() && this.failedAction() === 'resume',
  );
  readonly changedElsewhere = this.conflict.asReadonly();
  readonly workspaceChanged = this.replacementConflict.asReadonly();
  readonly taskUnavailable = this.unavailableTask.asReadonly();
  readonly active = computed(() => this.snapshot()?.active);
  readonly uncertain = computed(
    () => this.active()?.status === 'running' && !this.witnessed(),
  );
  readonly canSaveVerified = computed(() => {
    const active = this.active();
    if (!active || this.onBreak()) return false;
    const verified = elapsedActiveMs(
      active,
      active.timing?.elapsedAtAnchorMs ?? 0,
    );
    return verified >= (active.type === 'stopwatch' ? 60_000 : 1);
  });
  readonly settings = computed(
    () => this.snapshot()?.settings ?? defaultFocusSettings,
  );
  readonly pendingBreak = computed(() =>
    this.active()
      ? null
      : pendingBreakKind(this.snapshot()?.cycle, this.settings()),
  );
  readonly completedPomodoros = computed(
    () => this.snapshot()?.cycle?.completedFocusSessions ?? 0,
  );
  readonly onBreak = computed(() => {
    const type = this.active()?.type;
    return type === 'short-break' || type === 'long-break';
  });
  readonly phase = computed(() => {
    const loadError = this.loadError();
    if (loadError) return loadError;
    const state = this.snapshot();
    if (!state) return 'loading';
    return (
      state.active?.status ?? (state.cycle?.pendingBreak ? 'completed' : 'idle')
    );
  });
  readonly seconds = computed(() =>
    this.active()?.type === 'stopwatch'
      ? Math.floor(this.remaining() / 1000)
      : Math.ceil(this.remaining() / 1000),
  );

  constructor() {
    effect(() => {
      const revision = this.persistence.replacementRevision();
      if (!revision) return;
      untracked(() => {
        if (this.snapshot()?.metadata.generation !== revision)
          this.resetForReplacement();
        void this.sync();
      });
    });
    const visible = () => {
      this.observedAt = undefined;
      if (this.document.visibilityState === 'visible') void this.sync();
    };
    if (this.channel)
      this.channel.onmessage = ({ data }) => this.receiveWitness(data);
    this.document.addEventListener('visibilitychange', visible);
    this.document.defaultView?.addEventListener('pageshow', visible);
    this.document.defaultView?.addEventListener('focus', visible);
    const ticker = setInterval(() => {
      const now = this.sample();
      this.tick(now);
      if (
        !this.busy() &&
        now.monotonic - this.lastRead >= 2000 &&
        this.document.visibilityState === 'visible'
      )
        void this.sync();
    }, 250);
    inject(DestroyRef).onDestroy(() => {
      clearInterval(ticker);
      this.channel?.close();
      this.document.removeEventListener('visibilitychange', visible);
      this.document.defaultView?.removeEventListener('pageshow', visible);
      this.document.defaultView?.removeEventListener('focus', visible);
    });
    effect(() => {
      if (this.persistence.status() === 'ready')
        untracked(() => {
          if (this.loadError() === 'unavailable') void this.sync();
        });
    });
    effect(() => {
      if (this.persistence.retryRevision())
        untracked(() => {
          void this.retryLoad();
        });
    });
    void this.sync();
  }

  activate(mode: 'timer' | 'stopwatch', taskId = ''): void {
    if (this.busy() || this.hasError() || !this.ready() || this.uncertain())
      return;
    if (this.cues().focusSound || this.cues().breakSound)
      void this.signals.unlockAudio();
    const active = this.snapshot()?.active;
    if (this.phase() === 'idle' || this.phase() === 'completed')
      this.command(
        {
          type: this.pendingBreak()
            ? 'start-break'
            : mode === 'timer'
              ? 'start'
              : 'start-stopwatch',
          sessionId: createRecordId(),
          taskId: this.pendingBreak() ? undefined : taskId || undefined,
        },
        this.sample(),
      );
    else if (active)
      this.command(
        {
          type: active.status === 'running' ? 'pause' : 'resume',
          sessionId: active.sessionId,
        },
        this.sample(),
      );
  }

  act(type: 'extend' | 'skip-break' | 'assign-task', taskId?: string) {
    if (this.busy() || this.hasError() || this.uncertain()) return;
    const active = this.active();
    return this.command(
      { type, taskId, sessionId: active?.sessionId ?? createRecordId() },
      this.sample(),
    );
  }

  async queueTask(taskId: string) {
    const state = this.snapshot();
    if (!state || this.busy() || this.hasError() || !this.ready()) return;
    const write = ++this.writeGeneration;
    const queuedTask = taskId || null;
    this.working.set(true);
    this.unavailableTask.set(false);
    try {
      if (
        (await this.repository.queueFocusTask(
          queuedTask,
          state.metadata.generation,
        )) &&
        write === this.writeGeneration
      ) {
        this.snapshot.update(
          (current) => current && { ...current, queuedTask },
        );
        this.channel?.postMessage('changed');
      }
    } catch (error) {
      if (write !== this.writeGeneration) return;
      if (error instanceof UnavailableFocusTaskError)
        this.unavailableTask.set(true);
      else {
        this.failedAction.set('assign-task');
        this.failure.set(async () => {
          this.failure.set(null);
          await this.queueTask(taskId);
        });
      }
    } finally {
      this.working.set(false);
      await this.sync();
    }
  }

  async prepareStop() {
    const active = this.active();
    if (
      !active ||
      !this.ready() ||
      this.onBreak() ||
      this.busy() ||
      this.hasError() ||
      this.uncertain()
    )
      return;
    if (active.status === 'paused') return { active, resume: false };
    const result = await this.command(
      { type: 'pause', sessionId: active.sessionId },
      this.sample(),
    );
    const paused = this.active();
    if (
      result === 'committed' &&
      paused?.sessionId === active.sessionId &&
      paused.status === 'paused'
    )
      return { active: paused, resume: true };
    return undefined;
  }

  stopPomodoro() {
    const active = this.active();
    if (
      active?.type !== 'timer' ||
      this.busy() ||
      this.hasError() ||
      this.uncertain()
    )
      return;
    return this.command(
      { type: 'stop', sessionId: active.sessionId },
      this.sample(),
    );
  }

  saveVerified() {
    const active = this.active();
    if (
      !active ||
      !this.canSaveVerified() ||
      !this.uncertain() ||
      this.busy() ||
      this.hasError()
    )
      return;
    const now = this.sample();
    return this.command(
      { type: 'save-verified', sessionId: active.sessionId },
      now,
    );
  }

  stopDecision(expected: ActiveSession, type: 'save' | 'discard' | 'resume') {
    const state = this.snapshot();
    if (!state || !this.ready() || this.busy() || this.hasError()) return;
    return this.run(
      { ...state, active: expected },
      { type, sessionId: expected.sessionId },
      this.input(this.sample()),
    );
  }

  reviewTiming(): void {
    this.witnessRequest = undefined;
    void this.sync();
  }

  async discardUncertain(expected: ActiveSession): Promise<boolean> {
    const state = this.snapshot();
    if (
      !state ||
      !this.uncertain() ||
      !this.ready() ||
      this.busy() ||
      this.hasError()
    )
      return false;
    const result = await this.run(
      { ...state, active: expected },
      {
        type: this.onBreak() ? 'skip-break' : 'discard',
        sessionId: expected.sessionId,
      },
      this.input(this.sample()),
    );
    return result === 'committed';
  }

  settingsGeneration(): number | null {
    return this.snapshot()?.metadata.generation ?? null;
  }

  async configure(
    patch: Partial<Omit<WorkspaceSettings, 'id'>>,
    workspaceGeneration = this.settingsGeneration(),
    cues?: FocusCuePreferences,
  ): Promise<void> {
    const expected = this.snapshot();
    if (
      this.busy() ||
      !expected ||
      !this.ready() ||
      expected.metadata.generation !== workspaceGeneration
    )
      throw new Error('Focus settings are not ready');
    const generation = ++this.writeGeneration;
    this.working.set(true);
    try {
      const settings = await this.repository.updateFocusSettings(
        (current) => ({
          ...(current ?? defaultFocusSettings),
          ...patch,
        }),
        workspaceGeneration,
        cues,
      );
      if (generation !== this.writeGeneration)
        throw new Error('The workspace was replaced');
      const state = this.snapshot();
      if (state) this.adopt({ ...state, settings });
      this.channel?.postMessage('changed');
      if (cues) this.syncQueued = true;
    } finally {
      this.working.set(false);
      this.drainSync();
    }
  }

  async retry(): Promise<void> {
    if (!this.busy()) await this.failure()?.();
  }

  async retryLoad(): Promise<void> {
    if (!this.loadError()) return;
    await this.reading;
    if (this.loadError()) await this.sync(true);
  }

  private sample(): ClockSample {
    return { wall: Date.now(), monotonic: performance.now() };
  }

  private adopt(
    state: NonNullable<ReturnType<typeof this.snapshot>>,
    committedAt?: ClockSample,
  ): void {
    const previous = this.snapshot();
    if (previous && previous.metadata.generation !== state.metadata.generation)
      this.resetForReplacement();
    this.persistence.observeMetadata(state.metadata);
    const last = this.snapshot()?.active;
    const active = state.active;
    const now = this.sample();
    const sameRun =
      last?.status === 'running' &&
      active?.status === 'running' &&
      sameFocusRevision(last, active);
    if (!sameRun || committedAt) {
      this.anchor =
        committedAt && active?.status === 'running'
          ? recoveryAnchor(active, committedAt)
          : undefined;
      this.observedAt = undefined;
      this.lastSample = committedAt;
      this.unverifiedRevision = undefined;
      this.witnessRequest = undefined;
    }
    this.snapshot.set(state);
    this.witnessed.set(!!this.anchor);
    if (this.uncertain()) this.requestWitness(now.monotonic);
    if (active) this.updateDisplay(active, now);
    else
      this.remaining.set(
        state.cycle?.pendingBreak
          ? 0
          : this.settings().focusDurationMinutes * 60_000,
      );
  }

  private requestWitness(now: number): void {
    if (
      !this.channel ||
      (this.witnessRequest && now - this.witnessRequest.at < 750)
    )
      return;
    const request = { id: createRecordId(), at: now };
    const evidence = this.witness(request.id);
    if (!evidence) return;
    this.witnessRequest = request;
    this.channel.postMessage({ ...evidence, type: 'witness-request' });
  }

  private witness(request: string): FocusWitness | undefined {
    const state = this.snapshot();
    const active = state?.active;
    if (!state || active?.status !== 'running' || !active.timing) return;
    return {
      request,
      session: active.sessionId,
      revision: active.timing.revision,
      generation: state.metadata.generation,
    };
  }

  private receiveWitness(data: unknown): void {
    if (data === 'changed') {
      void this.sync();
      return;
    }
    if (
      !data ||
      typeof data !== 'object' ||
      !('request' in data) ||
      typeof data.request !== 'string' ||
      !('type' in data)
    )
      return;
    const witness = this.witness(data.request);
    if (
      !witness ||
      !('session' in data) ||
      !('revision' in data) ||
      !('generation' in data) ||
      data.session !== witness.session ||
      data.revision !== witness.revision ||
      data.generation !== witness.generation
    )
      return;
    const now = this.sample();
    if (
      data.type === 'witness-request' &&
      this.snapshot()?.ownsTimer &&
      this.anchor &&
      this.ready() &&
      !this.hasError()
    ) {
      this.tick(now);
      if (!this.anchor) return;
      this.channel?.postMessage({
        ...witness,
        type: 'witness-response',
        elapsedMs: elapsedSinceResume(this.anchor, now.monotonic),
      });
    } else if (
      data.type === 'witness-response' &&
      this.uncertain() &&
      this.unverifiedRevision !== witness.revision &&
      this.witnessRequest?.id === witness.request &&
      now.monotonic - this.witnessRequest.at <= 750 &&
      'elapsedMs' in data &&
      typeof data.elapsedMs === 'number' &&
      Number.isSafeInteger(data.elapsedMs) &&
      data.elapsedMs >= 0
    ) {
      this.anchor = { ...now, elapsedMs: data.elapsedMs };
      this.lastSample = now;
      this.witnessRequest = undefined;
      this.witnessed.set(true);
      this.tick(now);
    }
  }

  private updateDisplay(active: ActiveSession, now: ClockSample): void {
    const elapsed = this.anchor
      ? elapsedSinceResume(this.anchor, now.monotonic)
      : (active.timing?.elapsedAtAnchorMs ?? 0);
    this.remaining.set(
      active.type === 'stopwatch'
        ? elapsedActiveMs(active, elapsed)
        : remainingMs(active, elapsed),
    );
  }

  private tick(now: ClockSample): void {
    const active = this.snapshot()?.active;
    if (active?.status !== 'running' || !this.anchor || !this.ready()) return;
    const lastSample = this.lastSample;
    this.lastSample = now;
    if (
      !this.busy() &&
      !this.hasError() &&
      lastSample &&
      Math.abs(
        now.wall - lastSample.wall - (now.monotonic - lastSample.monotonic),
      ) >= 1000 &&
      (now.monotonic - lastSample.monotonic >= 60_000 ||
        (this.observedAt === undefined &&
          Math.abs(now.wall - lastSample.wall) >= 60_000))
    ) {
      this.unverifiedRevision = active.timing?.revision;
      this.anchor = undefined;
      this.witnessed.set(false);
      this.updateDisplay(active, now);
      return;
    }
    this.updateDisplay(active, now);
    const expired = active.plannedDurationMs !== null && this.remaining() === 0;
    if (this.snapshot()?.ownsTimer && !this.busy() && !this.hasError()) {
      if (expired)
        this.command({ type: 'recover', sessionId: active.sessionId }, now);
      else if (
        clockDisagrees(this.anchor, now) ||
        elapsedSinceResume(this.anchor, now.monotonic) -
          (active.timing?.elapsedAtAnchorMs ?? 0) >=
          5000
      )
        this.command({ type: 'checkpoint', sessionId: active.sessionId }, now);
    }
    if (!expired && this.document.visibilityState === 'visible')
      this.observedAt = now.monotonic;
  }

  private sync(retry = false): Promise<void> | undefined {
    if (
      !retry &&
      this.loadError() === 'unavailable' &&
      this.persistence.status() !== 'ready'
    )
      return;
    if (this.busy() || this.reading) {
      this.syncQueued = true;
      return this.reading;
    }
    this.lastRead = performance.now();
    this.reading = this.readSnapshot(retry).finally(() => {
      this.reading = undefined;
      this.tick(this.sample());
      this.drainSync();
    });
    return this.reading;
  }

  private async readSnapshot(retry: boolean): Promise<void> {
    const previousError = this.loadError();
    if (
      !retry &&
      (previousError === 'invalid' || previousError === 'invalid-record')
    ) {
      // Check for a replacement without retrying the invalid timer snapshot.
      await this.persistence.refreshMetadata().catch(() => undefined);
      return;
    }
    const generation = this.writeGeneration;
    try {
      const state = await (retry
        ? this.persistence.retryRead(() => this.repository.focusSnapshot())
        : this.repository.focusSnapshot());
      if (generation !== this.writeGeneration) return;
      this.adopt(state);
      this.loadError.set(null);
    } catch (error) {
      if (generation !== this.writeGeneration) return;
      if (error instanceof InvalidRecordError) this.rejectSnapshot(error);
      else if (!this.snapshot() || previousError)
        this.loadError.set('unavailable');
    }
  }

  private rejectSnapshot(error: InvalidRecordError): void {
    this.loadError.set(
      error instanceof InvalidActiveSessionError ? 'invalid' : 'invalid-record',
    );
    this.failure.set(null);
  }

  private resetForReplacement(): void {
    if (this.failure() || this.busy()) this.replacementConflict.set(true);
    this.writeGeneration++;
    this.anchor = undefined;
    this.observedAt = undefined;
    this.witnessed.set(false);
    this.witnessRequest = undefined;
    this.loadError.set(null);
    this.failure.set(null);
    this.failedAction.set(null);
    this.conflict.set(false);
    this.unavailableTask.set(false);
    this.outcome.set(null);
    this.snapshot.set(null);
  }

  private drainSync(): void {
    if (!this.syncQueued || this.busy() || this.reading) return;
    this.syncQueued = false;
    void this.sync();
  }

  private command(command: TimerCommand, now: ClockSample) {
    const expected = this.snapshot();
    return expected && this.ready()
      ? this.run(expected, command, this.input(now), now)
      : undefined;
  }

  private input(now: ClockSample): TimerInput {
    const elapsedMs = this.anchor
      ? elapsedSinceResume(this.anchor, now.monotonic)
      : (this.active()?.timing?.elapsedAtAnchorMs ?? 0);
    const observedCompletion =
      !!this.anchor &&
      (!clockDisagrees(this.anchor, now) ||
        (this.document.visibilityState === 'visible' &&
          this.observedAt !== undefined &&
          now.monotonic - this.observedAt < 2000));
    return {
      wall: now.wall,
      elapsedMs,
      observedCompletion,
      zone: localZone(now.wall),
      revision: createRecordId(),
    };
  }

  private async run(
    expected: NonNullable<ReturnType<typeof this.snapshot>>,
    command: TimerCommand,
    input: TimerInput,
    at = this.sample(),
    uncertainCompletion?: FocusSession,
  ): Promise<'committed' | 'conflict' | 'unchanged' | undefined> {
    if (this.busy()) return;
    const action = command.type;
    const generation = ++this.writeGeneration;
    this.working.set(true);
    this.conflict.set(false);
    this.replacementConflict.set(false);
    if (
      action === 'start' ||
      action === 'start-stopwatch' ||
      action === 'assign-task'
    )
      this.unavailableTask.set(false);
    let completion = uncertainCompletion;
    try {
      if (
        uncertainCompletion &&
        (await this.repository.focusCompletionCommitted(
          uncertainCompletion,
          expected.metadata.generation,
        ))
      ) {
        if (generation !== this.writeGeneration) return 'conflict';
        this.outcome.set(this.savedOutcome(uncertainCompletion));
        this.failure.set(null);
        this.failedAction.set(null);
        this.syncQueued = true;
        void this.history.changed();
        return 'committed';
      }
      let outcome: ReturnType<typeof this.outcome> = null;
      const state = await this.repository.updateFocus(
        expected,
        (snapshot, task) => {
          const next = transitionTimer(snapshot.active, command, input, {
            ...snapshot,
            task,
          });
          completion = next?.completion;
          if (completion) outcome = this.savedOutcome(completion);
          return next;
        },
        action,
        command.taskId,
      );
      if (generation !== this.writeGeneration) return 'conflict';
      const committed = state.result === 'committed';
      this.adopt(state, committed ? at : undefined);
      this.failure.set(null);
      this.failedAction.set(null);
      this.conflict.set(
        state.result === 'conflict' &&
          action !== 'recover' &&
          action !== 'checkpoint',
      );
      if (committed) this.channel?.postMessage('changed');
      if (committed && 'cue' in state && state.cue && expected.active)
        this.signals.deliver(
          state.cue,
          state.cues ?? defaultFocusCues,
          expected.active.sessionId,
        );
      if ('historyChanged' in state && state.historyChanged) {
        this.outcome.set(outcome);
        void this.history.changed();
      } else if (
        committed &&
        (action === 'start' || action === 'start-stopwatch')
      )
        this.outcome.set(null);
      return state.result;
    } catch (error) {
      if (generation !== this.writeGeneration) return 'conflict';
      if (error instanceof InvalidActiveSessionError)
        this.rejectSnapshot(error);
      else if (error instanceof UnavailableFocusTaskError)
        this.unavailableTask.set(true);
      else {
        this.failedAction.set(action);
        this.failure.set(() => {
          // User transitions use the retry instant. Completion keeps its
          // original deadline and attribution.
          if (
            !completion &&
            action !== 'stop' &&
            action !== 'save-verified' &&
            action !== 'checkpoint' &&
            action !== 'recover' &&
            sameFocusRevision(expected.active, this.snapshot()?.active)
          ) {
            const now = this.sample();
            return this.run(expected, command, this.input(now), now).then(
              () => undefined,
            );
          }
          return this.run(expected, command, input, at, completion).then(
            () => undefined,
          );
        });
      }
    } finally {
      this.working.set(false);
      this.drainSync();
    }
    return undefined;
  }

  private savedOutcome(completion: FocusSession) {
    return completion.type === 'stopwatch' ? 'stopwatch' : completion.status;
  }
}
