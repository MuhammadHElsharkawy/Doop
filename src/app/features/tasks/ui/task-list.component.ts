import { TaskReorderDirective } from './task-reorder.directive';
import { injectTaskText } from './task-messages';
import {
  ChangeDetectionStrategy,
  Component,
  DOCUMENT,
  DestroyRef,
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

type TaskAction = { task: Task; trigger: HTMLButtonElement };

@Component({
  selector: 'app-task-list',
  imports: [RouterLink, TaskReorderDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './task-list.component.html',
  styles: `
    .task-row {
      display: grid;
      grid-template-columns: 2.75rem minmax(0, 1fr) auto;
      align-items: center;
      column-gap: 0.625rem;
      padding: 0.375rem 0;
    }
    .task-row.manual-row {
      grid-template-columns: 2.75rem 2.75rem minmax(0, 1fr) auto;
    }
    .manual-row {
      position: relative;
      scroll-margin-block: 4rem 8rem;
    }
    .order-handle {
      touch-action: none;
      user-select: none;
      cursor: grab;
      color: var(--muted);
      display: grid;
      place-items: center;
      inline-size: 2.75rem;
      block-size: 2.75rem;
      border-radius: var(--radius-control);
    }
    .order-handle:hover,
    .order-handle:focus-visible {
      background: var(--hover);
      color: var(--accent);
    }
    .manual-row:has([aria-disabled='true'].order-handle) {
      pointer-events: none;
    }
    .sorting {
      user-select: none;
    }
    .sorting .task-row {
      pointer-events: none;
    }
    .task-row.dragging {
      position: relative;
      z-index: 2;
      background: var(--raised);
      box-shadow: var(--shadow-overlay);
      border-radius: var(--radius-control);
    }
    .dragging .order-handle {
      pointer-events: auto;
      cursor: grabbing;
    }
    @media (prefers-reduced-motion: no-preference) {
      .sorting .task-row:not(.dragging) {
        transition: translate var(--motion-detail) var(--motion-ease);
      }
    }
    .order-picker:popover-open {
      max-block-size: calc(100dvh - 2rem);
      overflow: auto;
      display: grid;
      gap: 0.75rem;
      position: fixed;
      inset: 0;
      margin: auto;
      inline-size: min(18rem, 100vw - 2rem);
      padding: 1rem;
      background: var(--raised);
      color: var(--text);
      border: 1px solid var(--control-border);
      overflow-wrap: anywhere;
      border-radius: var(--radius-control);
      box-shadow: var(--shadow-overlay);
    }
    .order-picker select {
      inline-size: 100%;
      min-block-size: 2.75rem;
      background: var(--raised);
      border: 1px solid var(--control-border);
    }
    .completion-target {
      display: grid;
      place-items: center;
      inline-size: 2.75rem;
      block-size: 2.75rem;
      border-radius: 50%;
    }
    .completion-target:not(:disabled):hover {
      background: var(--hover);
    }
    .completion-target:disabled {
      color: var(--disabled);
    }
    .completion-target span {
      display: grid;
      place-items: center;
      inline-size: 1.25rem;
      block-size: 1.25rem;
      border-radius: 50%;
      border: 1.5px solid var(--control-border);
      font-size: 0.8rem;
      line-height: 1;
    }
    .completion-target.is-complete span {
      background: var(--primary);
      border-color: var(--primary);
      color: var(--on-primary);
    }
    .task-priority {
      background: none;
      padding: 0;
      color: var(--secondary);
    }
    .task-priority::before {
      content: '';
      display: inline-block;
      inline-size: 0.32em;
      block-size: 0.32em;
      margin-inline-end: 0.5em;
      vertical-align: 0.15em;
      border-radius: 50%;
      background: currentColor;
    }
    .task-priority[data-priority='high'] {
      color: var(--danger);
    }
    .task-priority[data-priority='medium'] {
      color: var(--warning);
    }
    .task-secondary {
      display: contents;
    }
    .task-title-link {
      display: inline-flex;
      align-items: center;
      min-block-size: 1.5rem;
    }
    .task-more {
      display: inline-grid;
      appearance: none;
      place-items: center;
      inline-size: 2.75rem;
      block-size: 2.75rem;
      border: 0;
      border-radius: var(--radius-control);
      font-size: 1.5rem;
      line-height: 1;
      cursor: pointer;
    }
    .task-more[hidden] {
      display: none;
    }
    .task-more:is(:hover, [aria-expanded='true']) {
      background: var(--hover);
    }
    .task-secondary[popover] {
      display: none;
      position: fixed;
      inset: auto;
      margin: 0;
      padding: 0.25rem;
      inline-size: max-content;
      min-inline-size: 9rem;
      max-inline-size: calc(100vw - 1rem);
      max-block-size: calc(100dvh - var(--dock-height) - 1rem);
      overflow: auto;
      color: var(--text);
      background: var(--raised);
      border: 1px solid var(--control-border);
      border-radius: var(--radius-control);
      box-shadow: var(--shadow-overlay);
    }
    .task-secondary[popover]:popover-open {
      display: grid;
    }
    .task-secondary[popover] button {
      justify-content: start;
      text-align: start;
      border-color: transparent;
      background: transparent;
    }
    @media (width < 48rem) {
      .task-row {
        column-gap: 0.375rem;
      }
      .task-title-link {
        min-inline-size: 2.75rem;
        min-block-size: 2.75rem;
        max-inline-size: 100%;
      }
      .record-list .task-name {
        font-size: 0.9375rem;
        line-height: 1.17;
      }
      .task-row-actions {
        margin-inline-start: auto;
      }
    }
    .task-title-link:is(:hover, :focus-visible) {
      text-decoration: underline;
      text-underline-offset: 0.2em;
    }
  `,
})
export class TaskListComponent {
  readonly manual = input(false);
  readonly move = output<{ task: Task; delta: number }>();
  readonly tasks = input.required<readonly Task[]>();
  readonly today = input.required<LocalDate>();
  readonly counts = input<ReadonlyMap<string, number> | null>(null);
  readonly management = input(false);
  readonly busy = input(false);
  readonly toggleCompletion = output<TaskAction>();
  readonly detailsRequested = output<string>();
  readonly edit = output<TaskAction>();
  readonly remove = output<TaskAction>();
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

  protected readonly compact = signal(false);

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
    const document = inject(DOCUMENT);
    const viewport = document.defaultView?.matchMedia('(width < 48rem)');
    if (!viewport || !('showPopover' in document.documentElement)) return;
    const update = () => this.compact.set(viewport.matches);
    update();
    viewport.addEventListener('change', update);
    inject(DestroyRef).onDestroy(() =>
      viewport.removeEventListener('change', update),
    );
  }

  protected placeActions(panel: HTMLElement, trigger: HTMLButtonElement): void {
    const open = panel.matches(':popover-open');
    trigger.setAttribute('aria-expanded', String(open));
    if (!open) return;
    const bounds = trigger.getBoundingClientRect();
    const root = panel.ownerDocument.documentElement;
    const edge =
      getComputedStyle(trigger).direction === 'rtl'
        ? bounds.left
        : bounds.right - panel.offsetWidth;
    const left = Math.max(
      8,
      Math.min(edge, root.clientWidth - panel.offsetWidth - 8),
    );
    const dock = panel.ownerDocument.getElementById('primary-navigation');
    const bottom = Math.min(
      root.clientHeight,
      dock?.getBoundingClientRect().top ?? root.clientHeight,
    );
    const preferredTop =
      bounds.bottom + panel.offsetHeight + 8 <= bottom
        ? bounds.bottom
        : bounds.top - panel.offsetHeight;
    const top = Math.max(
      8,
      Math.min(preferredTop, bottom - panel.offsetHeight - 8),
    );
    panel.style.left = left + 'px';
    panel.style.top = top + 'px';
    panel
      .querySelector<HTMLButtonElement>('button:not(:disabled)')
      ?.focus({ preventScroll: true });
  }

  protected dismissActions(
    panel: HTMLElement,
    related?: EventTarget | null,
  ): void {
    if (!this.compact() || !panel.matches(':popover-open')) return;
    if (related instanceof Node && panel.contains(related)) return;
    panel.hidePopover();
  }

  protected invokeAction(
    action: 'edit' | 'remove',
    task: Task,
    button: HTMLButtonElement,
    more: HTMLButtonElement | undefined,
    panel: HTMLElement,
  ): void {
    this.dismissActions(panel);
    this[action].emit({ task, trigger: more ?? button });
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
