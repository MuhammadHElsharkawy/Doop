import {
  DOCUMENT,
  DestroyRef,
  Injectable,
  inject,
  signal,
} from '@angular/core';
import {
  defaultPreferences,
  PreferencesService,
} from '../preferences/preferences.service';
import type { WorkspaceMetadata } from '../domain/workspace-records';
import type { IsoInstant } from '../clock/local-date';
import { WorkspacePresence } from './workspace-presence';
import {
  WorkspaceDatabase,
  type StorageStatus,
} from '../database/workspace-database';
import { WorkspaceRepository } from './workspace.repository';

function selectDevelopmentProfile(window: Window | null): string {
  const key = 'doop.development-workspace';
  const requested = new URLSearchParams(window?.location.search).get(
    'developmentWorkspace',
  );
  try {
    if (requested === 'legacy-copy' || requested === 'main') {
      window?.sessionStorage.setItem(key, requested);
      return requested;
    }
    return window?.sessionStorage.getItem(key) ?? 'main';
  } catch {
    return requested ?? 'main';
  }
}

@Injectable({ providedIn: 'root' })
export class PersistenceService {
  private readonly preferences = inject(PreferencesService);
  private readonly state = signal<StorageStatus>('loading');
  private readonly developmentProfile = selectDevelopmentProfile(
    inject(DOCUMENT).defaultView,
  );
  readonly workspaceName =
    this.developmentProfile === 'legacy-copy'
      ? 'doop-development-v6-legacy-copy'
      : 'doop-development-v6';
  readonly presence = new WorkspacePresence(
    this.workspaceName + ':live-documents',
  );
  private readonly joinedWorkspace = this.presence
    .enter()
    .catch(() => undefined);
  private readonly database = new WorkspaceDatabase(
    this.workspaceName,
    (status) => this.state.set(status),
    () => this.preferences.legacyPreferences(),
    () => {
      void this.refreshMetadata().catch(() => undefined);
    },
    undefined,
    this.developmentProfile === 'legacy-copy'
      ? { copyFrom: 'doop-workspace', ready: this.joinedWorkspace }
      : { ready: this.joinedWorkspace },
  );
  private metadata?: WorkspaceMetadata;

  readonly status = this.state.asReadonly();
  private readonly retried = signal(0);
  readonly retryRevision = this.retried.asReadonly();
  private readonly replacement = signal(0);
  readonly replacementRevision = this.replacement.asReadonly();
  private readonly channel =
    typeof BroadcastChannel === 'undefined'
      ? undefined
      : this.workspaceChannel('replacement');
  readonly repositories = new WorkspaceRepository(this.database);

  constructor() {
    const document = inject(DOCUMENT);
    const refreshOnResume = () => {
      if (document.visibilityState === 'visible')
        void this.refreshMetadata().catch(() => undefined);
    };
    const leaveOnUnload = (event: PageTransitionEvent) => {
      if (!event.persisted) this.presence.leave();
    };
    document.addEventListener('visibilitychange', refreshOnResume);
    document.defaultView?.addEventListener('pageshow', refreshOnResume);
    document.defaultView?.addEventListener('pagehide', leaveOnUnload);
    if (this.channel)
      this.channel.onmessage = (event: MessageEvent<unknown>) => {
        if (event.data === 'replaced' || event.data === 'preferences')
          void this.refreshMetadata().catch(() => undefined);
      };
    inject(DestroyRef).onDestroy(() => {
      document.removeEventListener('visibilitychange', refreshOnResume);
      document.defaultView?.removeEventListener('pageshow', refreshOnResume);
      document.defaultView?.removeEventListener('pagehide', leaveOnUnload);
      this.channel?.close();
      this.presence.leave();
      this.database.close();
    });
    this.preferences.connect(async (key, value) => {
      const expected = this.metadata?.generation;
      const current = this.metadata ?? (await this.refreshMetadata());
      const saved = await this.repositories.writePreferences(
        (preferences) => ({ ...preferences, [key]: value }),
        expected ?? current.generation,
      );
      this.observeMetadata(saved);
      if (saved.generation !== (expected ?? current.generation))
        throw new Error('Workspace was replaced');
      this.channel?.postMessage('preferences');
      return saved.preferences ?? defaultPreferences;
    });
    void this.refreshMetadata().catch(() => undefined);
  }

  workspaceChannel(topic: string): BroadcastChannel {
    return new BroadcastChannel(this.workspaceName + ':' + topic);
  }

  currentGeneration(): number | null {
    return this.metadata?.generation ?? null;
  }

  openDataWorkspace() {
    return this.database.openPortableDatabase();
  }

  async dataCommitted() {
    await this.refreshMetadata();
    this.channel?.postMessage('replaced');
  }

  async exportBackup(at: IsoInstant): Promise<Blob> {
    return this.repositories.exportBackup(at);
  }

  async refreshMetadata(): Promise<WorkspaceMetadata> {
    let current = await this.repositories.readMetadata();
    if (!current.preferences) {
      const legacy = this.preferences.legacyPreferences();
      if (legacy)
        current = await this.repositories.initializePreferences(
          legacy,
          current.generation,
        );
    }
    this.observeMetadata(current);
    return current;
  }

  observeMetadata(current: WorkspaceMetadata): void {
    const previous = this.metadata;
    if (previous && current.revision < previous.revision) return;
    this.database.observeGeneration(current.generation);
    this.metadata = current;
    const replaced = current.generation > (previous?.generation ?? 0);
    if (replaced) {
      this.database.resetOperationFailures();
      this.replacement.set(current.generation);
    }
    const value = current.preferences;
    const old = previous?.preferences;
    if (
      replaced ||
      (value &&
        (!old ||
          value.language !== old.language ||
          value.theme !== old.theme ||
          value.appearance !== old.appearance))
    )
      this.preferences.adopt(value ?? defaultPreferences, replaced);
  }

  async retryRead<T>(read: () => Promise<T>): Promise<T> {
    await this.database.retryConnection();
    return read();
  }

  async retry(): Promise<void> {
    try {
      await this.database.retry();
      await this.refreshMetadata();
    } catch {
      // The underlying storage operation reports its own error.
    } finally {
      this.retried.update((revision) => revision + 1);
    }
  }
}
