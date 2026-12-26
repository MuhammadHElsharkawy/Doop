import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  inject,
  Injector,
  input,
  signal,
  viewChild,
} from '@angular/core';
import type { Habit } from '../../../core/domain/workspace-records';
import { LocalizationService } from '../../../core/localization/localization.service';
import { DialogComponent } from '../../../shared/ui/dialog.component';
import { HabitsService } from '../application/habits.service';

@Component({
  selector: 'app-habit-lifecycle',
  imports: [DialogComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './habit-lifecycle.component.html',
})
export class HabitLifecycleComponent {
  readonly habit = input<Habit>();
  readonly fallback = input<HTMLElement>();
  protected readonly habits = inject(HabitsService);
  protected readonly locale = inject(LocalizationService);
  protected readonly text = this.locale.habits;
  protected readonly feedback = signal<
    | 'historyCleared'
    | 'habitMoved'
    | 'archivedStatus'
    | 'restoredStatus'
    | 'removedStatus'
    | 'deleteUndone'
    | 'actionError'
    | null
  >(null);
  protected readonly tombstone = signal<Habit | null>(null);
  protected readonly deleting = signal<Habit | null>(null);
  protected readonly clearing = signal(false);
  protected readonly deletingBusy = signal(false);
  protected readonly deleteError = signal(false);
  protected readonly dialog =
    viewChild.required<DialogComponent>('confirmation');
  private readonly cancel =
    viewChild.required<ElementRef<HTMLButtonElement>>('cancel');
  private readonly injector = inject(Injector);
  private undoFallback?: HTMLElement;

  async archive(
    habit: Habit,
    fallback?: HTMLElement,
    trigger?: HTMLElement,
  ): Promise<void> {
    if (this.habits.busy()) return;
    this.feedback.set(null);
    const archiving = habit.status === 'active';
    try {
      await this.habits.archive(habit, archiving);
      this.feedback.set(archiving ? 'archivedStatus' : 'restoredStatus');
    } catch {
      this.feedback.set('actionError');
    } finally {
      afterNextRender(
        () => {
          const target =
            trigger?.isConnected && !trigger.matches(':disabled')
              ? trigger
              : fallback;
          target?.focus();
        },
        { injector: this.injector },
      );
    }
  }

  confirmDelete(
    habit: Habit,
    trigger: HTMLElement,
    fallback?: HTMLElement,
  ): void {
    this.clearing.set(false);
    this.deleting.set(habit);
    this.deleteError.set(false);
    this.undoFallback = fallback;
    this.dialog().open(trigger, fallback);
    this.cancel().nativeElement.focus();
  }

  confirmClear(
    habit: Habit,
    trigger: HTMLElement,
    fallback?: HTMLElement,
  ): void {
    this.confirmDelete(habit, trigger, fallback);
    this.clearing.set(true);
  }

  async move(habit: Habit, next: Habit, trigger: HTMLElement): Promise<void> {
    try {
      await this.habits.move(habit, next);
      this.feedback.set('habitMoved');
    } catch {
      this.feedback.set('actionError');
    }
    trigger.focus();
  }

  protected async remove(): Promise<void> {
    const habit = this.deleting();
    if (!habit || this.deletingBusy()) return;
    this.deletingBusy.set(true);
    this.deleteError.set(false);
    try {
      if (this.clearing()) {
        await this.habits.clearHistory(habit);
        this.feedback.set('historyCleared');
      } else {
        this.tombstone.set(await this.habits.remove(habit));
        this.feedback.set('removedStatus');
      }
      this.dialog().close();
    } catch {
      this.deleteError.set(true);
    } finally {
      this.deletingBusy.set(false);
    }
  }

  protected async undo(): Promise<void> {
    const tombstone = this.tombstone();
    if (!tombstone || this.habits.busy()) return;
    try {
      await this.habits.undoDelete(tombstone);
      this.tombstone.set(null);
      this.feedback.set('deleteUndone');
      afterNextRender(() => this.undoFallback?.focus(), {
        injector: this.injector,
      });
    } catch {
      this.feedback.set('actionError');
    }
  }
}
