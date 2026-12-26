import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import type { HabitIcon } from '../../core/domain/habit-icons';

const paths = {
  leaf: 'M4.5 18C4.5 9 9.5 5 19.5 4C18.5 14 14.5 19 4.5 18ZM4.5 18l10-9',
  stretch:
    'M12 3a2 2 0 1 1 0 4 2 2 0 0 1 0-4ZM4 9l8 2 8-2M12 11v4m0 0-5 6m5-6 5 6',
  speech: 'M4 5h16v11h-8l-5 4v-4H4ZM8 10h8m-8 3h5',
  water: 'M12 3c2 4 7 8 7 12s-3 6-7 6-7-2-7-6 5-8 7-12ZM8 15q0 3 3 3',
  edit: 'm13 6 5 5M4 20l4.5-1 12-12a1.4 1.4 0 0 0 0-2l-2-2a1.4 1.4 0 0 0-2 0l-12 12L4 20Z',
  circle: 'M20 12a8 8 0 1 1-16 0 8 8 0 0 1 16 0Z',
  book: 'M12 6v15M3 4h4a5 5 0 0 1 5 2 5 5 0 0 1 5-2h4v15h-4a5 5 0 0 0-5 2 5 5 0 0 0-5-2H3Z',
  walk: 'M15 4a2 2 0 1 1-4 0 2 2 0 0 1 4 0ZM6 12l4-4 4 1 2 4 3 1M11 9l-1 6-4 6m4-6 4 2 2 4',
};

export type IconName =
  | HabitIcon
  | keyof typeof paths
  | 'overview'
  | 'tasks'
  | 'habits'
  | 'focus'
  | 'progress'
  | 'settings'
  | 'focus-settings'
  | 'sidebar'
  | 'close'
  | 'download'
  | 'upload'
  | 'account'
  | 'account-close'
  | 'account-chevron'
  | 'brand'
  | 'plus'
  | 'create-task'
  | 'create-habit'
  | 'create-close'
  | 'desktop-create-plus'
  | 'tracking-attained'
  | 'tracking-check'
  | 'overview-book'
  | 'overview-walk'
  | 'summary-tasks'
  | 'summary-habits'
  | 'timer'
  | 'pomodoro';

@Component({
  selector: 'app-icon',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { 'aria-hidden': 'true' },
  template: `<svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.65"
    stroke-linecap="round"
    stroke-linejoin="round"
    focusable="false"
  >
    @if (paths[name()]; as path) {
      <path [attr.d]="path" />
    } @else {
      <use
        stroke="none"
        [attr.href]="
          'assets/doop-icons.svg#' + name() + (active() ? '-solid' : '')
        "
      />
    }
  </svg>`,
  styles: `
    :host {
      display: inline-flex;
      inline-size: 1.25em;
      block-size: 1.25em;
      flex: none;
    }
    svg {
      inline-size: 100%;
      block-size: 100%;
    }
  `,
})
export class IconComponent {
  readonly name = input.required<IconName>();
  readonly active = input(false);
  protected readonly paths: Partial<Record<IconName, string>> = paths;
}
