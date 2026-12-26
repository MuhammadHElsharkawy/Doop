import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  DOCUMENT,
  ElementRef,
  inject,
  Injector,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { toIsoInstant, toLocalDate } from '../../core/clock/local-date';
import { createRecordId } from '../../core/domain/record-id';
import { LocalizationService } from '../../core/localization/localization.service';
import { PersistenceService } from '../../core/persistence/persistence.service';
import {
  applyDataOperation,
  isDataIntent,
  isVerifiedEmpty,
  receiptFor,
  resetModel,
  type DataIntent,
  type DataOperation,
  type DataSnapshot,
} from '../../core/workspace-v6/data-operation';
import { readDevelopmentSnapshot } from '../../core/workspace-v6/development-workspace';
import { encodeRecoveryPortable } from '../../core/workspace-v6/codec';
import {
  mergePreferences,
  mergePreferenceValue,
  resolveMerge,
  reviewMerge,
  type MergePreference,
} from '../../core/workspace-v6/merge-plan';
import {
  canVerifyExternalFile,
  inspectBackup,
  SafetyCopy,
} from '../../core/workspace-v6/restore-review';
import { DialogComponent } from '../../shared/ui/dialog.component';
import { IconComponent } from '../../shared/ui/icon.component';
import { FocusTimerService } from '../focus/application/focus-timer.service';
import { defaultFocusSettings } from '../focus/domain/focus-settings';
import { dataOperationMessages } from './data-operation-messages';
import { settingsMessages } from './settings-messages';

type Message = keyof typeof dataOperationMessages.en;
type Plan = {
  intent: DataIntent;
  snapshot: DataSnapshot;
  safety: SafetyCopy | null;
  emptyException: boolean;
};

@Component({
  selector: 'app-data-management',
  imports: [DialogComponent, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './data-management.component.html',
  styles: `
    #settings-data {
      font: var(--display-weight) var(--overlay-title-size) /
        var(--display-leading) var(--font-display);
    }
    .data-actions {
      display: grid;
      margin-block-start: 0.5rem;
    }
    .data-actions .task-button {
      justify-content: space-between;
      min-block-size: 3rem;
      padding-inline: 0.125rem;
      border: none;
      border-block-end: 1px solid var(--border);
      border-radius: 0;
      background: transparent;
      text-align: start;
    }
    .data-actions .task-button:not(:disabled):hover {
      background: var(--hover);
    }
    .data-actions .task-button app-icon {
      inline-size: 1.25rem;
      block-size: 1.25rem;
      color: var(--secondary);
    }
  `,
})
export class DataManagementComponent {
  protected readonly locale = inject(LocalizationService);
  private readonly persistence = inject(PersistenceService);
  private readonly timer = inject(FocusTimerService);
  private readonly document = inject(DOCUMENT);
  private readonly injector = inject(Injector);
  private readonly dialog = viewChild.required<DialogComponent>('confirmation');
  private readonly cancel = viewChild<ElementRef<HTMLButtonElement>>('cancel');
  private readonly pendingKey =
    this.persistence.workspaceName + ':data-operation';
  protected readonly text = computed(
    () => settingsMessages[this.locale.language()],
  );
  protected readonly copy = computed(
    () => dataOperationMessages[this.locale.language()],
  );
  protected readonly plan = signal<Plan | null>(null);
  readonly settingsPending = input(false);
  protected readonly input = signal<Awaited<
    ReturnType<typeof inspectBackup>
  > | null>(null);
  protected readonly error = signal<Message | null>(null);
  protected readonly feedback = signal<Message | null>(null);
  protected readonly pending = signal<DataIntent | null>(null);
  protected readonly busy = signal(false);
  protected readonly safetyReady = signal(false);
  protected readonly stale = signal(false);
  protected readonly typedConfirmation = signal('');
  protected readonly recoverCleared = signal(false);
  protected readonly choices = signal(new Map<string, 'keep' | 'import'>());
  protected readonly preferences = signal(new Set<MergePreference>());
  protected readonly preferenceKeys = mergePreferences;
  protected readonly externalAvailable = canVerifyExternalFile();
  protected readonly coordinationAvailable =
    this.persistence.presence.supported;
  protected readonly protectedMode = computed(
    () => this.persistence.status() !== 'ready',
  );
  protected readonly review = computed(() => {
    const plan = this.plan();
    const input = this.input();
    if (!plan || plan.intent.kind !== 'merge' || !input) return null;
    return reviewMerge(plan.snapshot.model, input.model, this.recoverCleared());
  });
  protected readonly canCommit = computed(() => {
    const plan = this.plan();
    if (
      !plan ||
      this.protectedMode() ||
      this.pending() ||
      this.busy() ||
      this.stale() ||
      !this.persistence.presence.supported
    )
      return false;
    if (plan.intent.kind === 'clear' || plan.intent.kind === 'factory')
      return this.typedConfirmation() === 'DELETE';
    return (
      (plan.emptyException || this.safetyReady()) &&
      (this.review()?.choices.every(({ id }) => this.choices().has(id)) ?? true)
    );
  });

  constructor() {
    try {
      const raw = this.document.defaultView?.sessionStorage.getItem(
        this.pendingKey,
      );
      const pending: unknown = raw ? JSON.parse(raw) : null;
      if (isDataIntent(pending)) this.pending.set(pending);
    } catch {
      /* No draft was loaded. */
    }
  }

  private remember(intent: DataIntent | null) {
    const storage = this.document.defaultView?.sessionStorage;
    if (!storage) throw new Error('operation-storage-unavailable');
    if (intent) storage.setItem(this.pendingKey, JSON.stringify(intent));
    else storage.removeItem(this.pendingKey);
    this.pending.set(intent);
  }

  protected async checkStatus(): Promise<void> {
    const pending = this.pending();
    if (!pending || this.busy()) return;
    this.busy.set(true);
    try {
      const saved = await receiptFor(
        await this.persistence.openDataWorkspace(),
        pending,
      );
      if (saved) await this.persistence.dataCommitted();
      this.remember(null);
      this.error.set(saved ? null : 'missing');
      if (saved) {
        this.feedback.set('confirmed');
        if (this.plan()) this.dialog().close();
      }
    } catch {
      this.error.set('unknown');
    } finally {
      this.busy.set(false);
    }
  }

  protected retryStorage() {
    void this.persistence.retry();
  }

  private resetFeedback() {
    this.error.set(null);
    this.feedback.set(null);
  }

  private download(file: Blob) {
    const url = URL.createObjectURL(file);
    const anchor = this.document.createElement('a');
    anchor.href = url;
    anchor.download =
      'doop-backup-' + new Date().toISOString().slice(0, 10) + '.json';
    this.document.body.append(anchor);
    try {
      anchor.click();
    } finally {
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
    this.feedback.set('downloadRequested');
  }

  protected async export(): Promise<void> {
    if (this.busy()) return;
    this.resetFeedback();
    this.busy.set(true);
    try {
      this.download(
        await this.persistence.exportBackup(toIsoInstant(new Date())),
      );
    } catch {
      this.error.set('failed');
    } finally {
      this.busy.set(false);
    }
  }

  protected downloadValidated() {
    const checked = this.input();
    if (checked && !this.busy()) this.download(checked.portable);
  }

  protected async select(input: HTMLInputElement): Promise<void> {
    const file = input.files?.[0];
    input.value = '';
    if (!file || this.busy()) return;
    this.input.set(null);
    this.resetFeedback();
    this.busy.set(true);
    try {
      this.input.set(await inspectBackup(file));
    } catch {
      this.error.set('invalid');
    } finally {
      this.busy.set(false);
    }
  }

  protected async prepare(
    kind: DataOperation,
    trigger: HTMLElement,
  ): Promise<void> {
    if (this.busy() || this.pending()) return;
    this.resetFeedback();
    if (this.protectedMode()) {
      this.error.set('blocked');
      return;
    }
    this.busy.set(true);
    try {
      const snapshot = await readDevelopmentSnapshot(
        await this.persistence.openDataWorkspace(),
      );
      const { incarnation, generation, revision } = snapshot.head;
      const intent = {
        id: createRecordId(),
        kind,
        source: { incarnation, generation, revision },
      } as const;
      const emptyException = kind === 'replace' && isVerifiedEmpty(snapshot);
      const safety =
        kind === 'merge' || (kind === 'replace' && !emptyException)
          ? new SafetyCopy(await encodeRecoveryPortable(snapshot.model))
          : null;
      this.safetyReady.set(false);
      this.stale.set(false);
      this.typedConfirmation.set('');
      this.choices.set(new Map());
      this.preferences.set(new Set());
      this.recoverCleared.set(false);
      this.plan.set({ intent, snapshot, safety, emptyException });
      this.dialog().open(trigger);
      afterNextRender(() => this.cancel()?.nativeElement.focus(), {
        injector: this.injector,
      });
    } catch {
      this.error.set('blocked');
    } finally {
      this.busy.set(false);
    }
  }

  protected count(model: DataSnapshot['model']) {
    return [
      model.base.tasks.length,
      model.base.habits.length,
      model.base.sessions.length,
    ].join(' / ');
  }

  protected operationInfo(kind: DataOperation) {
    return this.copy()[`${kind}Info`];
  }

  protected inspect(group: Map<string, Record<string, unknown>[]>) {
    return JSON.stringify(Object.fromEntries(group), null, 2);
  }

  protected preferenceValue(
    model: DataSnapshot['model'],
    key: MergePreference,
  ) {
    return JSON.stringify(mergePreferenceValue(model, key)) ?? '—';
  }

  protected selectPreference(key: MergePreference, checked: boolean) {
    this.preferences.update((previous) => {
      const next = new Set(previous);
      if (checked) next.add(key);
      else next.delete(key);
      return next;
    });
  }

  protected selectChoice(id: string, value: string) {
    if (value !== 'keep' && value !== 'import') return;
    this.choices.update((current) => new Map(current).set(id, value));
  }

  protected allowRecovery(enabled: boolean) {
    this.choices.set(new Map());
    this.recoverCleared.set(enabled);
  }

  protected async verifySafety() {
    const safety = this.plan()?.safety;
    if (!safety || this.busy()) return;
    this.busy.set(true);
    this.error.set(null);
    this.safetyReady.set(false);
    try {
      await safety.save();
      this.safetyReady.set(true);
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError'))
        this.error.set('safetyFailed');
    } finally {
      this.busy.set(false);
    }
  }

  private ensureIdle() {
    if (
      !this.timer.ready() ||
      this.timer.busy() ||
      this.timer.hasError() ||
      this.timer.active() ||
      this.timer.pendingBreak() ||
      this.timer.uncertain() ||
      this.timer.queuedTask()
    )
      throw new Error('focus-blocked');
    if (
      this.settingsPending() ||
      /\/(tasks|habits)\/[^/]+/.test(this.document.location?.pathname ?? '')
    )
      throw new Error('drafts-blocked');
  }

  protected async confirm() {
    const plan = this.plan();
    if (!plan || !this.canCommit()) return;
    this.busy.set(true);
    this.error.set(null);
    const { intent } = plan;
    let submitted = false;
    try {
      this.ensureIdle();
      const source = this.input()?.model;
      const review = this.review();
      const selection =
        intent.kind === 'merge' && review
          ? resolveMerge(
              review,
              this.choices(),
              this.preferences(),
              defaultFocusSettings,
              this.recoverCleared(),
            )
          : null;
      if (selection && !selection.changed) {
        this.feedback.set('unchanged');
        this.dialog().close();
        return;
      }
      const model =
        selection?.model ??
        (intent.kind === 'replace'
          ? source
          : intent.kind === 'clear' || intent.kind === 'factory'
            ? resetModel(plan.snapshot, intent.kind, toLocalDate(new Date()))
            : undefined);
      if (!model) throw new Error('invalid-backup');
      const safety = plan.safety;
      await this.persistence.presence.exclusive(async () => {
        this.ensureIdle();
        const db = await this.persistence.openDataWorkspace();
        this.remember(intent);
        submitted = true;
        await applyDataOperation(
          db,
          intent,
          plan.snapshot,
          model,
          plan.emptyException,
          safety ? () => safety.reverify() : undefined,
        );
        if (!(await receiptFor(db, intent))) throw new Error('unconfirmed');
        await this.persistence.dataCommitted();
      });
      this.remember(null);
      this.feedback.set('confirmed');
      this.dialog().close();
    } catch (error) {
      if (submitted) {
        try {
          if (
            await receiptFor(await this.persistence.openDataWorkspace(), intent)
          ) {
            this.error.set('unknown');
            return;
          }
          this.remember(null);
        } catch {
          this.error.set('unknown');
          return;
        }
      }
      const reason = error instanceof Error ? error.message : '';
      const message: Message =
        reason === 'stale-plan'
          ? 'stale'
          : reason === 'other-tab' || reason === 'coordination-unavailable'
            ? 'coordinate'
            : reason === 'focus-blocked'
              ? 'focus'
              : reason === 'drafts-blocked'
                ? 'drafts'
                : reason.startsWith('safety-')
                  ? 'safetyFailed'
                  : intent.kind === 'merge'
                    ? 'incompatible'
                    : 'failed';
      if (message === 'stale') this.stale.set(true);
      if (message === 'safetyFailed') this.safetyReady.set(false);
      this.error.set(message);
    } finally {
      this.busy.set(false);
    }
  }
}
