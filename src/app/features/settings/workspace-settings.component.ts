import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import type { WorkspaceSettings } from '../../core/domain/workspace-records';
import { LocalizationService } from '../../core/localization/localization.service';
import {
  defaultDurationGoal,
  validGoalMinutes,
  type GoalPreference,
} from '../../core/domain/duration-goals';
import { DurationGoalsService } from '../../core/persistence/duration-goals.service';
import { PersistenceService } from '../../core/persistence/persistence.service';
import type { FocusCuePreferences } from '../../core/persistence/workspace.repository';
import { cueSound } from '../../core/workspace-v6/mixed-contract';
import { FocusCuesService } from '../focus/application/focus-cues.service';
import { FocusTimerService } from '../focus/application/focus-timer.service';
import { ambientSounds } from '../focus/domain/ambient-audio';
import {
  validBreakSetting,
  validFocusMinutes,
} from '../focus/domain/focus-settings';
import { focusMessages } from '../focus/pages/focus-messages';
import { settingsMessages } from './settings-messages';

const numericFields = [
  {
    key: 'focusDurationMinutes',
    label: 'focusMinutes',
    error: 'invalidFocus',
    min: 5,
    max: 480,
    step: 5,
  },
  {
    key: 'shortBreakDurationMinutes',
    label: 'short',
    error: 'invalidShort',
    min: 1,
    max: 60,
    step: 1,
  },
  {
    key: 'longBreakDurationMinutes',
    label: 'long',
    error: 'invalidLong',
    min: 1,
    max: 120,
    step: 1,
  },
  {
    key: 'focusSessionsBeforeLongBreak',
    label: 'frequency',
    error: 'invalidFrequency',
    min: 1,
    max: 12,
    step: 1,
  },
] as const;
type NumericField = (typeof numericFields)[number];
type Patch = Partial<Omit<WorkspaceSettings, 'id'>>;

@Component({
  selector: 'app-workspace-settings',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './workspace-settings.component.html',
})
export class WorkspaceSettingsComponent {
  protected readonly locale = inject(LocalizationService);
  protected readonly timer = inject(FocusTimerService);
  protected readonly cueService = inject(FocusCuesService);
  protected readonly goals = inject(DurationGoalsService);
  protected readonly cueText = computed(
    () => focusMessages[this.locale.language()],
  );
  protected readonly cueOptions = [
    { value: 'bell', label: 'bell' },
    { value: 'chime', label: 'chime' },
    { value: 'soft-tone', label: 'softTone' },
  ] as const;
  protected readonly cueDraft = signal<FocusCuePreferences | null>(null);
  protected readonly cueSaving = signal(false);
  protected readonly cueValues = computed(
    () => this.cueDraft() ?? this.timer.cues(),
  );
  protected readonly goalDraft = signal<GoalPreference | null>(null);
  protected readonly goalSaving = signal(false);
  protected readonly goalInvalid = signal(false);
  protected readonly goalValues = computed(
    () => this.goalDraft() ?? this.goals.today() ?? defaultDurationGoal,
  );
  readonly unresolved = computed(
    () =>
      !!(
        this.pending() ||
        this.cueDraft() ||
        this.goalDraft() ||
        this.goalInvalid()
      ),
  );
  readonly available = this.timer.ready;
  readonly weekStarts = [
    { value: 6, label: 'saturday' },
    { value: 0, label: 'sunday' },
    { value: 1, label: 'monday' },
  ] as const;
  protected readonly text = computed(
    () => settingsMessages[this.locale.language()],
  );
  protected readonly fields = numericFields;
  protected readonly sounds = ambientSounds;
  protected readonly volumeField = {
    key: 'ambientVolume',
    label: 'volume',
    error: 'invalidVolume',
    min: 0,
    max: 100,
    step: 1,
  } as const;
  protected readonly invalid = signal<
    Partial<Record<NumericField['key'] | 'ambientVolume', boolean>>
  >({});
  readonly pending = signal<Patch | null>(null);
  private pendingGeneration: number | null = null;
  readonly saving = signal(false);
  readonly weekStart = computed(
    () =>
      this.pending()?.weekStartsOn ?? this.timer.settings().weekStartsOn ?? 6,
  );
  protected readonly saved = signal(false);

  constructor() {
    const persistence = inject(PersistenceService);
    this.cueService.refreshPermission();
    effect(() => {
      if (!persistence.replacementRevision()) return;
      untracked(() => {
        this.invalid.set({});
        this.pending.set(null);
        this.saved.set(false);
        this.cueDraft.set(null);
        this.goalDraft.set(null);
        this.goalInvalid.set(false);
      });
    });
  }

  protected toggleCue(kind: 'focus' | 'break', enabled: boolean) {
    void this.saveCues({
      ...this.cueValues(),
      [kind === 'focus' ? 'focusEnabled' : 'breakEnabled']: enabled,
    });
  }

  protected changeCue(kind: 'focus' | 'break', sound: string) {
    if (sound && !cueSound(sound)) return;
    if (sound) void this.cueService.unlockAudio();
    void this.saveCues({
      ...this.cueValues(),
      [kind === 'focus' ? 'focusSound' : 'breakSound']: sound || null,
    });
  }

  protected changeCueVolume(value: number) {
    if (Number.isInteger(value) && value >= 0 && value <= 100)
      void this.saveCues({ ...this.cueValues(), volume: value });
  }

  protected async saveCues(draft: FocusCuePreferences | null) {
    if (!draft || this.cueSaving()) return;
    this.cueDraft.set(draft);
    this.cueSaving.set(true);
    try {
      await this.timer.configure({}, this.timer.settingsGeneration(), draft);
      this.cueDraft.set(null);
    } catch {
      // Keep the uncommitted values available for retry.
    } finally {
      this.cueSaving.set(false);
    }
  }

  protected async saveGoal(preference: GoalPreference | null) {
    if (!preference || this.goalSaving()) return;
    this.goalInvalid.set(!validGoalMinutes(preference.targetMinutes));
    if (this.goalInvalid()) {
      this.goalDraft.set(preference);
      return;
    }
    this.goalDraft.set(preference);
    this.goalSaving.set(true);
    try {
      await this.goals.save(preference);
      this.goalDraft.set(null);
    } catch {
      // Keep the uncommitted values available for retry.
    } finally {
      this.goalSaving.set(false);
    }
  }

  protected numberChanged(
    field: NumericField | typeof this.volumeField,
    input: HTMLInputElement,
  ): void {
    const number = input.valueAsNumber;
    const valid =
      field.key === 'focusDurationMinutes'
        ? validFocusMinutes(number)
        : field.key === 'ambientVolume'
          ? Number.isFinite(number) && number >= 0 && number <= 100
          : validBreakSetting(number, field.max);
    this.invalid.update((state) => ({ ...state, [field.key]: !valid }));
    if (valid) void this.save({ [field.key]: number });
  }

  protected transition(value: string): void {
    if (value === 'manual' || value === 'automatic')
      void this.save({ breakTransition: value });
  }

  changeWeekStart(value: string): void {
    const day = this.weekStarts.find(
      (choice) => String(choice.value) === value,
    );
    if (day) void this.save({ weekStartsOn: day.value });
  }

  protected sound(value: string): void {
    void this.save({
      ambientSound: this.sounds.find((sound) => sound === value) ?? null,
    });
  }

  async save(patch: Patch | null): Promise<void> {
    if (!patch) return;
    if (!this.pending())
      this.pendingGeneration = this.timer.settingsGeneration();
    this.pending.set({ ...this.pending(), ...patch });
    if (this.saving()) return;
    this.saved.set(false);
    this.saving.set(true);
    try {
      let draft = this.pending();
      while (draft) {
        await this.timer.configure(draft, this.pendingGeneration);
        if (draft === this.pending()) this.pending.set(null);
        draft = this.pending();
      }
      this.saved.set(true);
    } catch {
      // Retain unapplied values for the retry action.
    } finally {
      this.saving.set(false);
    }
  }
}
