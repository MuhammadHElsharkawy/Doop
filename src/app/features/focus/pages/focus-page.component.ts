import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  Injector,
  signal,
  viewChild,
} from '@angular/core';
import { Title } from '@angular/platform-browser';
import { ActivatedRoute, Router } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { LocalizationService } from '../../../core/localization/localization.service';
import { DialogComponent } from '../../../shared/ui/dialog.component';
import { IconComponent } from '../../../shared/ui/icon.component';
import { TasksService } from '../../tasks/application/tasks.service';
import { FocusHistoryComponent } from './focus-history.component';
import { AmbientSoundComponent } from './ambient-sound.component';
import { FocusTimerService } from '../application/focus-timer.service';
import { FocusCuesService } from '../application/focus-cues.service';
import { canExtendFocus, minStopwatchMs } from '../domain/focus-timer';
import { validBreakSetting, validFocusMinutes } from '../domain/focus-settings';
import { focusMessages } from './focus-messages';

type Panel = 'duration' | 'settings' | 'stop';
type FormError =
  'duration' | 'short' | 'long' | 'frequency' | 'volume' | 'write';

@Component({
  selector: 'app-focus-page',
  imports: [
    DialogComponent,
    IconComponent,
    FocusHistoryComponent,
    AmbientSoundComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    .focus-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.75rem;
    }
    .focus-frame {
      inline-size: min(100%, 65rem);
      text-align: center;
    }
    .focus-modes .task-button {
      border: 0;
      padding-inline: 1.125rem;
      border-radius: 99rem;
      background: transparent;
    }
    .focus-modes .task-button[aria-pressed='true'] {
      background: var(--accent-wash);
    }
    .timer-face {
      position: relative;
      display: grid;
      place-items: center;
      margin: 1.5rem auto;
      inline-size: min(100%, 20.25rem);
      aspect-ratio: 1;
    }
    .timer-face::before {
      content: '';
      position: absolute;
      inset: 0;
      border-radius: 50%;
      background: conic-gradient(
        var(--accent) var(--elapsed),
        var(--control-border) 0
      );
      mask:
        radial-gradient(
          farthest-side,
          transparent calc(100% - 0.45rem),
          #000 calc(100% - 0.4rem)
        ),
        repeating-conic-gradient(
          transparent 0deg 1deg,
          #000 1.5deg 70.5deg,
          transparent 71deg 72deg
        );
      mask-composite: intersect;
      pointer-events: none;
    }
    .timer-display {
      font-size: clamp(2.4rem, min(18vw, 8vh), 4.75rem);
      line-height: 1.05;
    }
    .timer-state {
      margin-block-end: 0.75rem;
      font-size: 0.875rem;
      font-weight: 700;
      color: var(--secondary);
    }
    .focus-frame .task-primary {
      min-inline-size: 8.5rem;
      min-block-size: 3rem;
      border-radius: 99rem;
    }
    @media (max-width: 47.999rem) {
      .timer-face {
        inline-size: min(100%, 16.125rem);
      }
      .timer-display {
        font-size: clamp(2rem, 15vw, 3.625rem);
      }
      .focus-header {
        padding-inline-end: 2.625rem;
      }
    }
    @media (forced-colors: active) {
      .timer-face::before {
        background: CanvasText;
      }
    }
    button[aria-pressed='true'] {
      border-color: var(--accent);
      color: var(--accent);
      background: var(--accent-wash);
    }
    button[aria-disabled='true'] {
      opacity: 0.55;
      cursor: default;
    }
    section button,
    section select {
      min-block-size: 44px;
    }
  `,
  templateUrl: './focus-page.component.html',
})
export class FocusPageComponent {
  protected readonly timer = inject(FocusTimerService);
  protected readonly cues = inject(FocusCuesService);
  protected readonly tasks = inject(TasksService);
  protected readonly selectedTask = this.timer.queuedTask;
  protected readonly taskSelection = computed(() => {
    const active = this.timer.active();
    return active && !this.timer.onBreak()
      ? (active.taskId ?? '')
      : this.selectedTask();
  });
  protected readonly locale = inject(LocalizationService);
  protected readonly mode = signal<'timer' | 'stopwatch'>('timer');
  protected readonly panel = signal<Panel | null>(null);
  protected readonly formError = signal<FormError | null>(null);
  protected readonly presetError = signal(false);
  protected readonly presets = [25, 45, 60];
  protected readonly canExtend = computed(() =>
    canExtendFocus(this.timer.active()),
  );
  protected readonly timerProgress = computed(() => {
    const target = this.timer.active()?.plannedDurationMs;
    return target ? Math.max(0, 1 - (this.timer.seconds() * 1000) / target) : 0;
  });
  protected readonly outcomeLabel = computed(() => {
    const outcome = this.timer.lastOutcome();
    if (outcome === 'partial') return this.text().interruptedSaved;
    if (outcome === 'completed') return this.text().completedSaved;
    return outcome === 'stopwatch' ? this.text().stopwatchSaved : null;
  });
  protected readonly dialog = viewChild.required<DialogComponent>('dialog');
  protected readonly stopContext =
    signal<Awaited<ReturnType<FocusTimerService['prepareStop']>>>(undefined);
  private readonly continueButton =
    viewChild<ElementRef<HTMLButtonElement>>('continueButton');
  private readonly primary =
    viewChild<ElementRef<HTMLButtonElement>>('primary');
  private readonly title = inject(Title);
  private readonly injector = inject(Injector);
  private panelGeneration: number | null = null;
  protected readonly text = computed(
    () => focusMessages[this.locale.language()],
  );
  protected readonly blocked = computed(
    () => this.timer.busy() || this.timer.hasError(),
  );
  protected readonly customHours = computed(() =>
    Math.floor(this.timer.settings().focusDurationMinutes / 60),
  );
  protected readonly customMinutes = computed(
    () => this.timer.settings().focusDurationMinutes % 60,
  );
  protected readonly canSave = computed(() => {
    const active = this.stopContext()?.active;
    return (
      active?.type === 'timer' ||
      (active?.type === 'stopwatch' &&
        active.accumulatedActiveMs >= minStopwatchMs)
    );
  });
  protected readonly dialogHeading = computed(() => {
    if (this.panel() === 'duration') return this.text().custom;
    if (this.panel() === 'settings') return this.text().settings;
    return this.stopContext()?.active.type === 'stopwatch'
      ? this.text().stopWatchTitle
      : this.text().stopTitle;
  });
  protected readonly heading = computed(() => {
    const type = this.timer.active()?.type;
    const pending = this.timer.pendingBreak();
    if (type === 'long-break' || pending === 'long')
      return this.text().longBreak;
    if (type === 'short-break' || pending === 'short')
      return this.text().shortBreak;
    return (type ?? this.mode()) === 'stopwatch'
      ? this.text().stopwatch
      : this.text().mode;
  });
  private readonly digits = computed(
    () =>
      new Intl.NumberFormat(this.locale.language(), {
        minimumIntegerDigits: 2,
        useGrouping: false,
      }),
  );
  private readonly minutes = computed(
    () =>
      new Intl.NumberFormat(this.locale.language(), {
        style: 'unit',
        unit: 'minute',
        unitDisplay: 'short',
      }),
  );
  protected readonly display = computed(() => {
    const seconds =
      this.timer.phase() === 'idle' && this.mode() === 'stopwatch'
        ? 0
        : this.timer.seconds();
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor(seconds / 60) % 60;
    return (hours ? [hours, minutes, seconds % 60] : [minutes, seconds % 60])
      .map((value) => this.digits().format(value))
      .join(':');
  });
  protected readonly action = computed(() => {
    const phase = this.timer.phase();
    if (phase === 'running') return this.text().pause;
    if (phase === 'paused') return this.text().resume;
    if (phase === 'completed') return this.text().startBreak;
    return this.text().start;
  });

  constructor() {
    const route = inject(ActivatedRoute);
    const router = inject(Router);
    const query = toSignal(route.queryParamMap);
    let handledTask: string | null = null;
    effect(() => this.title.setTitle(this.locale.text().focus + ' · Doop'));
    effect(() => {
      const requestedTask = query()?.get('task') ?? null;
      if (!requestedTask) handledTask = null;
      if (
        !requestedTask ||
        requestedTask === handledTask ||
        this.tasks.status() !== 'ready' ||
        !this.timer.ready() ||
        this.blocked() ||
        this.timer.uncertain()
      )
        return;
      const task = this.tasks
        .available()
        .find(
          (task) =>
            task.id === requestedTask &&
            task.status === 'pending' &&
            !task.deletedAt,
        );
      handledTask = requestedTask;
      void router.navigate(['/focus'], { replaceUrl: true });
      if (task) {
        if (this.timer.active() && !this.timer.onBreak())
          void this.timer.act('assign-task', task.id);
        else void this.timer.queueTask(task.id);
      }
    });
    effect(() => {
      if (this.timer.taskUnavailable()) {
        void this.tasks.retry();
      }
    });
  }

  protected async selectTask(select: HTMLSelectElement): Promise<void> {
    if (!this.timer.active() || this.timer.onBreak())
      await this.timer.queueTask(select.value);
    else await this.timer.act('assign-task', select.value || undefined);
    select.value = this.taskSelection();
  }

  protected async endUncertain(): Promise<void> {
    const active = this.timer.active();
    if (active && (await this.timer.discardUncertain(active)))
      afterNextRender(() => this.primary()?.nativeElement.focus(), {
        injector: this.injector,
      });
  }

  protected async saveVerified(event: MouseEvent): Promise<void> {
    const trigger = event.currentTarget;
    if ((await this.timer.saveVerified()) === 'committed')
      this.restoreRetryFocus(trigger);
  }

  protected cycleLabel(): string {
    const format = new Intl.NumberFormat(this.locale.language());
    return this.text()
      .cycleProgress.replace(
        '{count}',
        format.format(this.timer.completedPomodoros()),
      )
      .replace(
        '{total}',
        format.format(this.timer.settings().focusSessionsBeforeLongBreak),
      );
  }

  protected minuteLabel(minutes: number): string {
    return this.minutes().format(minutes);
  }

  protected async preset(minutes: number): Promise<void> {
    if (this.blocked()) return;
    this.presetError.set(false);
    try {
      await this.timer.configure({ focusDurationMinutes: minutes });
    } catch {
      this.presetError.set(true);
    }
  }

  protected open(panel: Panel, trigger: HTMLElement): void {
    if (this.blocked()) return;
    this.formError.set(null);
    if (panel === 'settings') this.cues.refreshPermission();
    this.presetError.set(false);
    this.panel.set(panel);
    this.panelGeneration = this.timer.settingsGeneration();
    this.dialog().open(trigger);
    afterNextRender(() => this.continueButton()?.nativeElement.focus(), {
      injector: this.injector,
    });
  }

  protected async openStop(trigger: HTMLElement): Promise<void> {
    if (this.timer.active()?.type === 'timer') {
      if ((await this.timer.stopPomodoro()) === 'committed')
        this.restoreRetryFocus(trigger);
      return;
    }
    const context = await this.timer.prepareStop();
    if (context) {
      if (context.active.type === 'stopwatch') this.mode.set('stopwatch');
      this.stopContext.set(context);
      this.open('stop', trigger);
    }
  }

  protected closed(): void {
    const context = this.stopContext();
    this.stopContext.set(undefined);
    this.panel.set(null);
    if (context?.resume) void this.timer.stopDecision(context.active, 'resume');
  }

  protected async decide(action: 'save' | 'discard'): Promise<void> {
    const context = this.stopContext();
    if (!context || this.blocked() || (action === 'save' && !this.canSave()))
      return;
    const result = await this.timer.stopDecision(context.active, action);
    if (result === 'committed' || result === 'conflict') this.finishStop();
  }

  protected async retryStop(): Promise<void> {
    await this.timer.retry();
    if (!this.timer.hasError()) this.finishStop();
  }

  private finishStop(): void {
    this.stopContext.set(undefined);
    this.dialog().close();
  }

  protected async saveSettings(
    event: SubmitEvent,
    form: HTMLFormElement,
  ): Promise<void> {
    event.preventDefault();
    if (this.blocked()) return;
    this.formError.set(null);
    const value = (name: string) => {
      const field = form.elements.namedItem(name);
      return field instanceof HTMLInputElement ? field.valueAsNumber : NaN;
    };
    try {
      if (this.panel() === 'duration') {
        const hours = value('hours');
        const minutes = value('minutes');
        const duration = hours * 60 + minutes;
        if (
          !Number.isInteger(hours) ||
          hours < 0 ||
          minutes < 0 ||
          minutes > 55 ||
          minutes % 5 !== 0 ||
          !validFocusMinutes(duration)
        ) {
          this.formError.set('duration');
          form.querySelector<HTMLInputElement>('input')?.focus();
          return;
        }
        await this.timer.configure(
          { focusDurationMinutes: duration },
          this.panelGeneration,
        );
      } else {
        for (const field of ['short', 'long', 'frequency'] as const) {
          const max = field === 'short' ? 60 : field === 'long' ? 120 : 12;
          if (!validBreakSetting(value(field), max)) {
            this.formError.set(field);
            form
              .querySelector<HTMLInputElement>('[name="' + field + '"]')
              ?.focus();
            return;
          }
        }
        const fields = new FormData(form);
        const transition = fields.get('transition');
        const volume = value('cueVolume');
        if (!Number.isInteger(volume) || volume < 0 || volume > 100) {
          this.formError.set('volume');
          return;
        }
        const soundOn = (name: string) =>
          (['bell', 'chime', 'soft-tone'] as const).find(
            (sound) => fields.get(name) === sound,
          ) ?? null;
        const focusSound = soundOn('focusSound');
        const breakSound = soundOn('breakSound');
        if (focusSound || breakSound) void this.cues.unlockAudio();
        await this.timer.configure(
          {
            shortBreakDurationMinutes: value('short'),
            longBreakDurationMinutes: value('long'),
            focusSessionsBeforeLongBreak: value('frequency'),
            breakTransition: transition === 'manual' ? 'manual' : 'automatic',
          },
          this.panelGeneration,
          {
            focusEnabled: fields.has('focusNotification'),
            breakEnabled: fields.has('breakNotification'),
            focusSound,
            breakSound,
            volume,
          },
        );
      }
      this.dialog().close();
    } catch {
      this.formError.set('write');
    }
  }

  protected async retry(event: MouseEvent): Promise<void> {
    const trigger = event.currentTarget;
    await this.timer.retry();
    if (!this.timer.hasError()) this.restoreRetryFocus(trigger);
  }

  protected async retryLoad(event: MouseEvent): Promise<void> {
    const trigger = event.currentTarget;
    await this.timer.retryLoad();
    if (this.timer.ready()) this.restoreRetryFocus(trigger);
  }

  private restoreRetryFocus(trigger: EventTarget | null): void {
    afterNextRender(
      () => {
        const primary = this.primary()?.nativeElement;
        const focused = primary?.ownerDocument.activeElement;
        if (
          primary &&
          (focused === trigger || focused === primary.ownerDocument.body)
        )
          primary.focus();
      },
      { injector: this.injector },
    );
  }
}
