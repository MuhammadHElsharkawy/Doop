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
import { LocalCalendarService } from '../clock/local-calendar.service';
import { focusTotals, type FocusEvidence } from '../domain/focus-metrics';
import type { FocusSession } from '../domain/workspace-records';
import { PersistenceService } from './persistence.service';

@Injectable({ providedIn: 'root' })
export class FocusHistoryService {
  private readonly document = inject(DOCUMENT);
  private readonly persistence = inject(PersistenceService);
  private readonly repository = this.persistence.repositories.sessions;
  private readonly snapshot = signal<{
    rows: FocusSession[];
    evidence: FocusEvidence;
  } | null>(null);
  private readonly state = signal<'loading' | 'ready' | 'error'>('loading');
  private readonly calendar = inject(LocalCalendarService);
  private request = 0;
  private retrying = false;
  private readonly channel =
    typeof BroadcastChannel === 'undefined'
      ? undefined
      : this.persistence.workspaceChannel('focus-history');

  readonly sessions = computed(() => this.snapshot()?.rows ?? null);
  readonly evidence = computed(() => this.snapshot()?.evidence ?? null);
  readonly status = this.state.asReadonly();
  readonly today = computed(() => {
    const snapshot = this.snapshot();
    if (!snapshot) return null;
    return focusTotals(snapshot.rows, snapshot.evidence, this.calendar.today());
  });

  constructor() {
    effect(() => {
      if (!this.persistence.replacementRevision()) return;
      untracked(() => {
        this.snapshot.set(null);
        this.state.set('loading');
        void this.refresh();
      });
    });
    effect(() => {
      if (this.persistence.status() !== 'ready' || this.retrying) return;
      untracked(() => {
        if (this.status() === 'error') void this.refresh();
      });
    });
    const resume = () => {
      if (this.document.visibilityState !== 'visible') return;
      void this.refresh();
    };
    if (this.channel)
      this.channel.onmessage = (event: MessageEvent<unknown>) => {
        if (event.data === 'changed') void this.refresh();
      };
    this.document.addEventListener('visibilitychange', resume);
    this.document.defaultView?.addEventListener('focus', resume);
    this.document.defaultView?.addEventListener('pageshow', resume);
    inject(DestroyRef).onDestroy(() => {
      this.channel?.close();
      this.document.removeEventListener('visibilitychange', resume);
      this.document.defaultView?.removeEventListener('focus', resume);
      this.document.defaultView?.removeEventListener('pageshow', resume);
    });
    void this.refresh();
  }

  private readonly rowGenerations = new WeakMap<FocusSession, number>();

  async refresh(): Promise<void> {
    const request = ++this.request;
    try {
      const { rows, metadata, evidence } =
        await this.repository.historySnapshot();
      if (request !== this.request) return;
      this.persistence.observeMetadata(metadata);
      for (const row of rows) this.rowGenerations.set(row, metadata.generation);
      this.snapshot.set({
        rows,
        evidence: new Map(
          evidence.map(({ sessionId, segments }) => [sessionId, segments]),
        ),
      });
      this.state.set('ready');
    } catch {
      if (request !== this.request) return;
      this.snapshot.set(null);
      this.state.set('error');
    }
  }

  async retry(): Promise<void> {
    this.retrying = true;
    try {
      await this.persistence.retry();
      await this.refresh();
    } finally {
      this.retrying = false;
    }
  }

  async changed(): Promise<void> {
    this.channel?.postMessage('changed');
    await this.refresh();
  }

  async edit(
    session: FocusSession,
    change: 'delete' | { taskId: string | null } | { undoRevision: number },
  ) {
    const generation = this.rowGenerations.get(session);
    if (generation === undefined) return 'conflict' as const;
    const result = await this.repository.editHistory(
      session,
      generation,
      change,
    );
    if (result === 'saved' || typeof result === 'number') await this.changed();
    else if (result === 'conflict') await this.refresh();
    return result;
  }
}
