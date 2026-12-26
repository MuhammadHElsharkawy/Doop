import {
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { isLocalDate, type LocalDate } from '../../../core/clock/local-date';
import { selectFocusHistory } from '../../../core/domain/focus-metrics';
import type { FocusSession } from '../../../core/domain/workspace-records';
import { focusDurationFormatter } from '../../../core/localization/focus-metric-labels';
import { LocalizationService } from '../../../core/localization/localization.service';
import { FocusHistoryService } from '../../../core/persistence/focus-history.service';
import { DialogComponent } from '../../../shared/ui/dialog.component';
import { DurationGoalsService } from '../../../core/persistence/duration-goals.service';
import {
  defaultDurationGoal,
  validGoalMinutes,
} from '../../../core/domain/duration-goals';
import { TasksService } from '../../tasks/application/tasks.service';
import { focusExtras } from './focus-extras-messages';
import { focusMessages } from './focus-messages';

@Component({
  selector: 'app-focus-history',
  imports: [DialogComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './focus-history.component.html',
})
export class FocusHistoryComponent {
  protected readonly goals = inject(DurationGoalsService);
  protected readonly locale = inject(LocalizationService);
  protected readonly history = inject(FocusHistoryService);
  protected readonly tasks = inject(TasksService);
  protected readonly taskOptions = computed(() =>
    this.tasks.available().filter((task) => !task.deletedAt),
  );
  private readonly availableIds = computed(
    () => new Set(this.taskOptions().map(({ id }) => id)),
  );
  protected readonly text = computed(() => focusExtras[this.locale.language()]);
  protected readonly goal = computed(
    () => this.goals.today() ?? defaultDurationGoal,
  );
  protected readonly goalText = computed(() =>
    this.locale.language() === 'ar'
      ? {
          enable: 'تفعيل هدف التركيز اليومي',
          progress: 'التقدم نحو هدف التركيز اليومي',
          minutes: 'مدة الهدف بالدقائق',
          invalid: 'أدخل من ١٥ إلى ٧٢٠ دقيقة بزيادة ١٥ دقيقة.',
        }
      : {
          enable: 'Enable daily focus goal',
          progress: 'Daily focus goal progress',
          minutes: 'Daily goal in minutes',
          invalid: 'Enter 15 to 720 minutes in steps of 15.',
        },
  );
  protected readonly counts = this.history.today;
  protected readonly date = signal<LocalDate | null>(null);
  protected readonly rows = computed(() =>
    selectFocusHistory(this.history.sessions() ?? [], this.date()),
  );
  protected readonly hasLegacyRows = computed(() =>
    this.rows().some(
      (row) =>
        row.actualDurationSeconds > 0 && !this.history.evidence()?.has(row.id),
    ),
  );
  protected readonly selected = signal<FocusSession | null>(null);
  protected readonly assigning = signal(false);
  protected readonly taskChoice = signal('');
  protected readonly mutatingHistory = signal(false);
  protected readonly historyError = signal<
    'deleteError' | 'assignError' | 'historyConflict' | 'unavailableTask' | null
  >(null);
  protected readonly historyNotice = signal<
    'deleted' | 'taskSaved' | 'restored' | null
  >(null);
  protected readonly undo = signal<{
    session: FocusSession;
    revision: number;
  } | null>(null);
  protected readonly undoError = signal(false);
  protected readonly saving = signal(false);
  protected readonly goalFeedback = signal<
    'invalidGoal' | 'goalSaved' | 'goalError' | null
  >(null);

  private readonly dialog = viewChild.required<DialogComponent>('confirm');
  private readonly cancel =
    viewChild.required<ElementRef<HTMLButtonElement>>('cancel');
  private readonly filter =
    viewChild.required<ElementRef<HTMLInputElement>>('dateFilter');
  private readonly numberFormat = computed(
    () => new Intl.NumberFormat(this.locale.language()),
  );
  private readonly timestampFormat = computed(
    () =>
      new Intl.DateTimeFormat(this.locale.language(), {
        dateStyle: 'medium',
        timeStyle: 'medium',
        calendar: 'gregory',
      }),
  );
  private readonly recordedTimeFormat = computed(
    () =>
      new Intl.DateTimeFormat(this.locale.language(), {
        dateStyle: 'medium',
        timeStyle: 'medium',
        calendar: 'gregory',
        timeZone: 'UTC',
      }),
  );
  protected readonly formatDuration = computed(() =>
    focusDurationFormatter(this.locale.language()),
  );

  protected number(value: number): string {
    return this.numberFormat().format(value);
  }

  protected timestamp(value: string): string {
    return this.timestampFormat().format(new Date(value));
  }

  protected recordedEnd(row: FocusSession): string {
    const end = new Date(
      Date.parse(row.endedAt) - row.completionTimezoneOffsetMinutes * 60_000,
    );
    return this.recordedTimeFormat().format(end);
  }

  protected filterDate(value: string): void {
    this.date.set(isLocalDate(value) ? value : null);
  }

  protected async saveGoal(
    event: SubmitEvent,
    field: HTMLInputElement,
    enabled: boolean,
  ): Promise<void> {
    event.preventDefault();
    if (this.saving() || !this.goals.goals()) return;
    const value = field.valueAsNumber;
    if (!validGoalMinutes(value)) {
      this.goalFeedback.set('invalidGoal');
      field.focus();
      return;
    }
    this.saving.set(true);
    try {
      await this.goals.save({ enabled, targetMinutes: value });
      this.goalFeedback.set('goalSaved');
    } catch {
      this.goalFeedback.set('goalError');
    } finally {
      this.saving.set(false);
    }
  }

  protected openRemove(session: FocusSession, trigger: HTMLElement): void {
    this.openHistory(session, trigger, false);
  }

  protected openAssign(session: FocusSession, trigger: HTMLElement): void {
    this.openHistory(session, trigger, true);
  }

  protected taskUnavailable(taskId: string | null): boolean {
    return !!taskId && !this.availableIds().has(taskId);
  }

  private openHistory(
    session: FocusSession,
    trigger: HTMLElement,
    assigning: boolean,
  ): void {
    this.selected.set(session);
    this.assigning.set(assigning);
    this.taskChoice.set(session.taskId ?? '');
    this.historyError.set(null);
    this.historyNotice.set(null);
    this.dialog().open(trigger, this.filter().nativeElement);
    this.cancel().nativeElement.focus();
  }

  protected async saveHistory(): Promise<void> {
    const session = this.selected();
    const assigning = this.assigning();
    const taskId = this.taskChoice() || null;
    if (
      !session ||
      this.mutatingHistory() ||
      this.historyError() === 'historyConflict' ||
      (assigning && taskId === session.taskId)
    )
      return;
    this.mutatingHistory.set(true);
    this.historyError.set(null);
    try {
      const result = await this.history.edit(
        session,
        assigning ? { taskId } : 'delete',
      );
      if (result === 'saved' || typeof result === 'number') {
        if (typeof result === 'number') {
          this.undo.set({ session, revision: result });
          this.undoError.set(false);
        }
        this.historyNotice.set(assigning ? 'taskSaved' : 'deleted');
        this.dialog().close();
      } else {
        this.historyError.set(
          result === 'conflict' ? 'historyConflict' : 'unavailableTask',
        );
      }
    } catch {
      this.historyError.set(assigning ? 'assignError' : 'deleteError');
    } finally {
      this.mutatingHistory.set(false);
    }
  }

  protected async undoDelete(): Promise<void> {
    const undo = this.undo();
    if (!undo || this.mutatingHistory()) return;
    this.mutatingHistory.set(true);
    this.undoError.set(false);
    try {
      const result = await this.history.edit(undo.session, {
        undoRevision: undo.revision,
      });
      this.undo.set(null);
      if (result === 'saved') this.historyNotice.set('restored');
      else this.undoError.set(true);
    } catch {
      this.undoError.set(true);
    } finally {
      this.mutatingHistory.set(false);
      if (!this.undo()) this.filter().nativeElement.focus();
    }
  }

  protected closed(): void {
    this.selected.set(null);
  }

  protected readonly modeLabel = computed(
    () => focusMessages[this.locale.language()],
  );
}
