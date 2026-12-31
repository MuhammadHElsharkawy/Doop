import { TaskReorderDirective } from './task-reorder.directive';
import { injectTaskText } from './task-messages';
import {
  type AnimationCallbackEvent,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  viewChild,
  afterEveryRender,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import type { LocalDate } from '../../../core/clock/local-date';
import type { Task } from '../../../core/domain/workspace-records';
import { LocalizationService } from '../../../core/localization/localization.service';
import { isOverdue } from '../domain/task-rules';

let nextTaskListId = 0;

@Component({
  selector: 'app-task-list',
  imports: [RouterLink, TaskReorderDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './task-list.component.html',
  styleUrl: './task-list.component.css',
})
export class TaskListComponent {
  readonly manual = input(false);
  readonly leaveRow = output<AnimationCallbackEvent>();
  readonly move = output<{ task: Task; delta: number }>();
  readonly tasks = input.required<readonly Task[]>();
  readonly today = input.required<LocalDate>();
  readonly counts = input<ReadonlyMap<string, number> | null>(null);
  readonly showDate = input(false);
  readonly busy = input(false);
  readonly toggleCompletion = output<{
    task: Task;
    trigger: HTMLButtonElement;
  }>();
  readonly detailsRequested = output<string>();

  private readonly locale = inject(LocalizationService);
  protected readonly text = injectTaskText();
  protected readonly isOverdue = isOverdue;
  private readonly dateFormatter = computed(
    () =>
      new Intl.DateTimeFormat(this.locale.language(), {
        dateStyle: 'medium',
        timeZone: 'UTC',
        calendar: 'gregory',
      }),
  );
  protected readonly numbers = computed(
    () => new Intl.NumberFormat(this.locale.language()),
  );

  private origins?: Map<Element, number>;

  protected requestMove(task: Task, delta: number) {
    if (!delta || this.busy() || !this.manual()) return;
    // Capture the preview before the transaction. Angular keeps each row by task ID.
    const list = this.rows().nativeElement;
    const top = list.getBoundingClientRect().top;
    this.origins = new Map(
      Array.from(list.children, (row) => [
        row,
        row.getBoundingClientRect().top - top,
      ]),
    );
    this.move.emit({ task, delta });
  }
  protected readonly actionId = 'task-actions-' + ++nextTaskListId + '-';

  protected readonly ordering = signal<Task | null>(null);
  private readonly picker = viewChild<ElementRef<HTMLElement>>('picker');
  private readonly rows = viewChild.required<ElementRef<HTMLElement>>('rows');

  private opener?: HTMLButtonElement;

  protected openOrder(event: MouseEvent, task: Task, index: number) {
    const panel = this.picker()?.nativeElement;
    if (event.defaultPrevented || this.busy() || !panel) return;
    this.ordering.set(task);
    this.opener = event.currentTarget as HTMLButtonElement;
    panel.querySelector('select')!.selectedIndex = index;
    panel.showPopover();
  }
  protected syncPicker(panel: HTMLElement, select: HTMLSelectElement) {
    if (panel.matches(':popover-open')) {
      select.focus();
      return;
    }
    this.ordering.set(null);
    const active = panel.ownerDocument.activeElement;
    if (panel.contains(active) || active === panel.ownerDocument.body)
      this.opener?.focus({ preventScroll: true });
    this.opener = undefined;
  }
  protected applyPosition(panel: HTMLElement, target: number) {
    const task = this.ordering();
    panel.hidePopover();
    this.opener?.focus({ preventScroll: true });
    if (!task) return;
    const source = this.tasks().indexOf(task);
    if (source >= 0) this.requestMove(task, target - source);
  }

  constructor() {
    afterEveryRender(() => {
      const origins = this.origins;
      if (!origins || this.busy()) return;
      this.origins = undefined;
      const list = this.rows().nativeElement;
      const rows = Array.from(list.children) as HTMLElement[];
      for (const row of rows) row.style.removeProperty('translate');
      if (
        !this.manual() ||
        window.matchMedia('(prefers-reduced-motion: reduce)').matches
      )
        return;
      const top = list.getBoundingClientRect().top;
      const motion = getComputedStyle(list);
      const duration = parseFloat(motion.getPropertyValue('--motion-detail'));
      const easing = motion.getPropertyValue('--motion-ease').trim();
      for (const row of rows) {
        const before = origins.get(row);
        if (before === undefined) continue;
        const delta = before - (row.getBoundingClientRect().top - top);
        if (Math.abs(delta) < 1) continue;
        row.animate(
          [{ transform: 'translateY(' + delta + 'px)' }, { transform: 'none' }],
          { duration, easing },
        );
      }
    });
  }

  protected dateLabel(date: LocalDate): string {
    return this.dateFormatter().format(new Date(date + 'T00:00:00Z'));
  }

  protected requestDetails(event: MouseEvent, id: string): void {
    if (
      event.button === 0 &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.shiftKey &&
      !event.altKey
    )
      this.detailsRequested.emit(id);
  }

  protected progress(task: Task): string {
    const counts = this.counts();
    if (task.expectedSessions === null)
      return this.text().actualSessions.replace(
        '{actual}',
        this.numbers().format(counts?.get(task.id) ?? 0),
      );
    const expected = this.numbers().format(task.expectedSessions ?? 0);
    if (!counts)
      return this.text().sessionTarget.replace('{expected}', expected);
    return this.text()
      .sessionProgress.replace('{expected}', expected)
      .replace('{actual}', this.numbers().format(counts.get(task.id) ?? 0));
  }
}
