import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  inject,
  Injector,
  input,
  output,
  viewChild,
} from '@angular/core';
import { DialogMotionDirective } from './overlay-motion.directive';
import { IconComponent } from './icon.component';

@Component({
  selector: 'app-dialog',
  imports: [DialogMotionDirective, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <dialog
      #panel
      class="motion-sheet"
      [appDialogMotion]="busy()"
      [attr.aria-label]="heading()"
      [attr.aria-describedby]="descriptionId() || null"
      [class.full-height-sheet]="fullHeightSheet()"
      [class.sticky-header]="stickyHeader()"
      (close)="restoreFocus()"
    >
      <div class="dialog-header">
        <h2>{{ heading() }}</h2>
        <button
          type="button"
          class="icon-button"
          [attr.aria-label]="closeLabel()"
          [title]="closeLabel()"
          [disabled]="busy()"
          (click)="close()"
        >
          <app-icon name="close" />
        </button>
      </div>
      <ng-content />
    </dialog>
  `,
  styleUrl: './dialog.component.css',
})
export class DialogComponent {
  readonly heading = input.required<string>();
  readonly closeLabel = input.required<string>();
  readonly descriptionId = input('');
  readonly busy = input(false);
  readonly fullHeightSheet = input(false);
  readonly stickyHeader = input(false);
  readonly closed = output<void>();
  private readonly panel =
    viewChild.required<ElementRef<HTMLDialogElement>>('panel');
  private readonly motion = viewChild.required(DialogMotionDirective);
  private trigger?: HTMLElement;
  private fallback?: HTMLElement;
  private readonly injector = inject(Injector);

  open(trigger: HTMLElement, fallback?: HTMLElement): void {
    if (this.panel().nativeElement.open) return;
    this.trigger = trigger;
    this.fallback = fallback;
    this.motion().open();
  }

  close(): void {
    this.motion().close();
  }

  protected restoreFocus(): void {
    if (this.panel().nativeElement.open) return;
    const trigger = this.trigger;
    const fallback = this.fallback ?? trigger?.closest<HTMLElement>('main');
    this.trigger = undefined;
    this.fallback = undefined;
    this.closed.emit();
    afterNextRender(
      () => {
        if (this.panel().nativeElement.open) return;
        const target =
          trigger?.isConnected &&
          !trigger.matches(':disabled') &&
          trigger.getClientRects().length
            ? trigger
            : fallback;
        target?.focus();
      },
      { injector: this.injector },
    );
  }
}
