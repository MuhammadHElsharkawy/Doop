import { NgTemplateOutlet } from '@angular/common';
import { injectTaskText } from './task-messages';
import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import type { Task } from '../../../core/domain/workspace-records';
import { LocalizationService } from '../../../core/localization/localization.service';
import { IconComponent } from '../../../shared/ui/icon.component';
import {
  priorities,
  validateTaskDraft,
  type DraftField,
  type TaskDraft,
} from '../domain/task-rules';

@Component({
  selector: 'app-task-form',
  imports: [NgTemplateOutlet, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './task-form.component.html',
  styleUrls: [
    '../../../shared/ui/record-editor-sheet.css',
    './task-form.component.css',
  ],
  styles: `
    summary {
      cursor: pointer;
      min-block-size: 2.75rem;
      padding-block: 0.625rem;
    }
    .task-form textarea {
      width: 100%;
      resize: vertical;
    }
    .task-form-properties {
      display: grid;
      gap: 0.75rem;
    }
    @media (min-width: 23rem) {
      .task-form-properties {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }
    }
  `,
})
export class TaskFormComponent {
  readonly task = input<Task | null>(null);
  readonly saving = input(false);
  readonly saveError = input(false);
  readonly submitted = output<TaskDraft>();
  readonly cancelled = output<void>();
  protected readonly locale = inject(LocalizationService);
  protected readonly text = injectTaskText();
  protected readonly priorities = priorities;
  protected readonly invalid = signal<DraftField[]>([]);
  private readonly title =
    viewChild.required<ElementRef<HTMLInputElement>>('title');
  private readonly dateInput =
    viewChild.required<ElementRef<HTMLInputElement>>('dateInput');

  constructor() {
    afterNextRender(() => this.title().nativeElement.focus());
  }

  protected submit(event: SubmitEvent, form: HTMLFormElement): void {
    event.preventDefault();
    if (this.saving()) return;
    const fields = new FormData(form);
    const result = validateTaskDraft(
      {
        title: String(fields.get('title') ?? ''),
        priority: String(fields.get('priority') ?? ''),
        dueDate: String(fields.get('dueDate') ?? ''),
        expectedSessions: String(fields.get('expectedSessions') ?? ''),
        description: String(fields.get('description') ?? ''),
        tags: String(fields.get('tags') ?? ''),
      },
      this.dateInput().nativeElement.validity.badInput,
    );
    if (result.valid) {
      this.invalid.set([]);
      this.submitted.emit(result.draft);
      return;
    }
    this.invalid.set(result.invalid);
    const first = result.invalid[0];
    if (first) {
      const control = form.querySelector<HTMLElement>('[name="' + first + '"]');
      const details = control?.closest('details');
      if (details) details.open = true;
      control?.focus();
    }
  }
}
