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
import {
  defaultDurationGoal,
  goalOn,
  type GoalPreference,
} from '../domain/duration-goals';
import { PersistenceService } from './persistence.service';

@Injectable({ providedIn: 'root' })
export class DurationGoalsService {
  private readonly persistence = inject(PersistenceService);
  private readonly calendar = inject(LocalCalendarService);
  private readonly repository = this.persistence.repositories;
  private readonly snapshot = signal<Awaited<
    ReturnType<typeof this.repository.readDurationGoals>
  > | null>(null);
  private readonly channel =
    typeof BroadcastChannel === 'undefined'
      ? undefined
      : this.persistence.workspaceChannel('duration-goals');
  private revision = 0;
  readonly error = signal(false);
  readonly goals = computed(() => this.snapshot()?.goals ?? null);
  readonly today = computed(() =>
    goalOn(this.goals() ?? [], this.calendar.today()),
  );

  constructor() {
    const document = inject(DOCUMENT);
    const window = document.defaultView;
    const refresh = () => void this.refresh();
    const visible = () => {
      if (document.visibilityState === 'visible') refresh();
    };
    window?.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', visible);
    if (this.channel) this.channel.onmessage = refresh;
    effect(() => {
      this.persistence.replacementRevision();
      this.calendar.today();
      if (this.persistence.status() === 'ready') untracked(refresh);
    });
    inject(DestroyRef).onDestroy(() => {
      this.channel?.close();
      window?.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', visible);
    });
  }

  async refresh() {
    const request = ++this.revision;
    try {
      let snapshot = await this.repository.readDurationGoals();
      if (!snapshot.goals.length) {
        try {
          await this.repository.setDurationGoal(
            this.calendar.today(),
            undefined,
            defaultDurationGoal,
            snapshot.generation,
          );
        } catch (error) {
          if (!(
            error instanceof DOMException && error.name === 'ConstraintError'
          ))
            throw error;
        }
        snapshot = await this.repository.readDurationGoals();
      }
      if (request === this.revision) {
        this.snapshot.set(snapshot);
        this.error.set(false);
      }
    } catch {
      if (request === this.revision) {
        this.snapshot.set(null);
        this.error.set(true);
      }
    }
  }

  async save(preference: GoalPreference) {
    const snapshot = this.snapshot();
    if (!snapshot) throw new Error('Focus goal history is unavailable');
    const date = this.calendar.today();
    try {
      await this.repository.setDurationGoal(
        date,
        goalOn(snapshot.goals, date),
        preference,
        snapshot.generation,
      );
    } finally {
      await this.refresh();
    }
    this.channel?.postMessage('changed');
  }
}
