import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  inject,
  signal,
} from '@angular/core';
import { animateToast } from './overview-motion';
import { IconComponent } from './icon.component';

@Component({
  selector: 'app-success-toast',
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { role: 'status', 'aria-atomic': 'true' },
  template: `
    @if (message(); as text) {
      <div
        class="success-toast"
        (animate.enter)="animateToast($event, true)"
        (animate.leave)="animateToast($event, false)"
      >
        <app-icon name="tracking-check" aria-hidden="true" />
        <span>{{ text }}</span>
      </div>
    }
  `,
  styles: `
    :host {
      position: fixed;
      z-index: 4;
      inset-block-start: max(1rem, env(safe-area-inset-top));
      inset-inline: 0;
      margin-inline: auto;
      inline-size: fit-content;
      max-inline-size: min(24rem, 100% - 9rem);
      pointer-events: none;
    }

    .success-toast {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      padding: 0.75rem 1rem;
      border: 1px solid var(--border);
      border-radius: var(--radius-control);
      background: var(--success-surface);
      color: var(--success);
      box-shadow: var(--shadow-overlay);
      font-size: 0.9375rem;
      font-weight: 600;
      line-height: 1.4;
      overflow-wrap: anywhere;
    }

    @media (max-width: 47.999rem) {
      :host {
        inset-block: auto calc(var(--dock-height) + 0.75rem);
        inset-inline: calc(var(--overview-inset) + 3rem)
          calc(var(--overview-inset) + 4.125rem);
        max-inline-size: none;
      }

      .success-toast {
        padding: 0.625rem 0.5rem;
        font-size: 0.875rem;
      }
    }
  `,
})
export class SuccessToastComponent {
  protected readonly animateToast = animateToast;
  protected readonly message = signal('');
  private timeout?: ReturnType<typeof setTimeout>;

  constructor() {
    inject(DestroyRef).onDestroy(() => clearTimeout(this.timeout));
  }

  show(message: string): void {
    clearTimeout(this.timeout);
    this.message.set(message);
    this.timeout = setTimeout(() => this.dismiss(), 4000);
  }

  dismiss(): void {
    clearTimeout(this.timeout);
    this.message.set('');
  }
}
