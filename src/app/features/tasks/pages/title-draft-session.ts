import { signal } from '@angular/core';
import { StaleWorkspaceError } from '../../../core/database/workspace-database';
import { createRecordId } from '../../../core/domain/record-id';
import type { Task } from '../../../core/domain/workspace-records';
import {
  newTaskDraftIdentity,
  type TaskDraft,
  type DraftField,
  type TaskDraftIdentity,
  type TaskDraftIntent,
  type TaskDraftRepository,
} from '../../../core/persistence/task-title-drafts';
import { TasksService } from '../application/tasks.service';

import { sameTaskValue } from '../../../core/domain/task-fields';

export class PropertyDraftSession<K extends DraftField> {
  readonly identity: TaskDraftIdentity;
  readonly problem = signal(false);
  readonly kept = signal(false);
  readonly uncertain = signal(false);
  private baseline: Task[K];
  private latest?: TaskDraftIntent;
  private confirmed?: TaskDraftIntent;
  private uncertainAttempt?: TaskDraftIntent;
  private verifiedAttempt?: TaskDraftIntent;
  private stored: boolean;
  private serial: Promise<unknown> = Promise.resolve();
  private scheduled = false;

  constructor(
    private readonly tasks: TasksService,
    private readonly drafts: TaskDraftRepository,
    task: Task,
    generation: number,
    private readonly field: K,
    private readonly parse: (text: string) => Task[K] | undefined,
    restored?: TaskDraft,
  ) {
    this.identity = restored ?? newTaskDraftIdentity(task, generation, field);
    this.baseline = task[field];
    this.latest = restored?.input ?? undefined;
    this.stored = !!restored;
    this.kept.set(this.stored);
  }

  stage(text: string): void {
    this.latest = { id: createRecordId(), text };
    this.kept.set(false);
    this.schedule();
  }

  confirm(text: string): void {
    this.confirmed =
      this.latest?.text === text ? this.latest : { id: createRecordId(), text };
  }

  cancelInput(): void {
    this.latest = this.confirmed;
    this.kept.set(false);
    this.schedule();
  }

  unchanged(value: Task[K]): void {
    const attempt = this.confirmed;
    if (attempt && sameTaskValue(this.parse(attempt.text), value)) {
      if (this.latest?.id === attempt.id) this.latest = undefined;
      this.confirmed = undefined;
      this.schedule();
    }
  }

  discard(): Promise<void> {
    return this.run(async () => {
      if (this.stored || this.latest || this.confirmed) {
        await this.drafts.discard(this.identity);
        this.stored = false;
      }
      this.latest = undefined;
      this.confirmed = undefined;
      this.uncertainAttempt = undefined;
      this.verifiedAttempt = undefined;
      this.uncertain.set(false);
      this.kept.set(false);
      this.problem.set(false);
    });
  }

  retryCheckpoint(): void {
    this.schedule();
  }

  checkStatus(): Promise<void> {
    return this.run(async () => {
      const attempt = this.uncertainAttempt;
      if (!attempt) return;
      const outcome = await this.drafts
        .outcome(this.identity, attempt)
        .catch(() => undefined);
      if (outcome === undefined) return;
      this.uncertainAttempt = undefined;
      this.uncertain.set(false);
      if (outcome !== 'prepared') this.verifiedAttempt = attempt;
    });
  }

  save(
    task: Task,
    value: Task[K],
    generation: number,
    mayStart: () => boolean,
  ) {
    const attempt = this.confirmed;
    return this.run(async () => {
      if (
        this.uncertainAttempt ||
        !attempt ||
        !sameTaskValue(this.parse(attempt.text), value)
      )
        throw new Error('Task draft is not prepared');
      const drafts = this.drafts;
      const input = this.latest ?? attempt;
      let result: Awaited<ReturnType<TasksService['saveDetailField']>>;
      if (this.verifiedAttempt?.id === attempt.id) {
        const outcome = await drafts
          .outcome(this.identity, attempt)
          .catch(() => undefined);
        if (!outcome || outcome === 'prepared') {
          this.uncertainAttempt = attempt;
          this.uncertain.set(true);
          throw new Error('Task property save outcome is unavailable');
        }
        await this.tasks.retry();
        result = { kind: 'committed', task: outcome };
      } else {
        try {
          await drafts.checkpoint(
            this.identity,
            this.stored,
            task[this.field],
            input,
            {
              id: attempt.id,
              value,
            },
          );
          this.stored = true;
          this.problem.set(false);
          this.kept.set(this.latest?.id === input.id);
        } catch (error) {
          if (error instanceof StaleWorkspaceError)
            return { kind: 'workspace' } as const;
          this.problem.set(true);
          throw error;
        }
        if (!mayStart())
          throw new Error('Task property editor is no longer active');
        try {
          result = await this.tasks.saveDetailField(
            task,
            this.field,
            value,
            generation,
            drafts.settle(this.identity, attempt),
          );
        } catch (error) {
          const outcome = await drafts
            .outcome(this.identity, attempt)
            .catch(() => undefined);
          if (outcome === 'prepared') throw error;
          if (!outcome) {
            this.uncertainAttempt = attempt;
            this.uncertain.set(true);
            throw error;
          }
          await this.tasks.retry();
          result = { kind: 'committed', task: outcome };
        }
      }
      if (result.kind !== 'committed') return result;
      this.verifiedAttempt = undefined;
      this.baseline = result.task[this.field];
      if (this.latest?.id === attempt.id) {
        this.latest = undefined;
        this.kept.set(false);
      }
      if (this.confirmed?.id === attempt.id) this.confirmed = undefined;
      if (input.id === attempt.id) {
        // Receipt cleanup is separate from the committed task outcome.
        try {
          await drafts.discard(this.identity, undefined, attempt.id);
          this.stored = false;
        } catch {
          // An interrupted cleanup leaves a receipt without a recoverable edit.
        }
      }
      return result;
    });
  }

  private schedule(): void {
    if (this.scheduled) return;
    this.scheduled = true;
    void this.run(async () => {
      this.scheduled = false;
      if (this.uncertainAttempt) return;
      const input = this.latest;
      if (input) {
        await this.drafts.checkpoint(
          this.identity,
          this.stored,
          this.baseline,
          input,
        );
        this.stored = true;
        this.kept.set(this.latest?.id === input.id);
      } else if (this.stored && !this.confirmed) {
        await this.drafts.discard(this.identity);
        this.stored = false;
        this.kept.set(false);
      }
      this.problem.set(false);
    }).catch((error: unknown) => {
      this.problem.set(!(error instanceof StaleWorkspaceError));
    });
  }

  private run<T>(operation: () => Promise<T>): Promise<T> {
    const next = this.serial.then(operation);
    this.serial = next.catch(() => undefined);
    return next;
  }
}
