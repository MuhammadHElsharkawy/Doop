import { Directive, ElementRef, inject, input } from '@angular/core';

@Directive({
  selector: 'dialog[appDialogMotion]',
  exportAs: 'dialogMotion',
  host: {
    class: 'motion-dialog',
    '(cancel)': 'cancel($event)',
    '(pointerdown)': 'startPointer($event)',
    '(click)': 'onClick($event)',
  },
})
export class DialogMotionDirective {
  readonly busy = input(false, { alias: 'appDialogMotion' });
  private readonly panel =
    inject<ElementRef<HTMLDialogElement>>(ElementRef).nativeElement;
  private backdropPress = false;

  open(): void {
    const panel = this.panel;
    if (panel.open) return;
    this.backdropPress = false;
    // Capture the invoker before showModal dismisses the native auto popover.
    const menu = panel.ownerDocument.querySelector<HTMLElement>(
      '[popover]:popover-open',
    );
    panel.showModal();
    if (menu && !menu.matches(':popover-open')) {
      const exit = menu.getAnimations?.() ?? [];
      if (exit.length) {
        panel.setAttribute('data-waiting', '');
        void Promise.allSettled(
          exit.map((animation) => animation.finished),
        ).then(() => panel.removeAttribute('data-waiting'));
      }
    }
  }

  protected cancel(event: Event): void {
    event.preventDefault();
    if (!this.busy()) this.close();
  }

  protected startPointer(event: PointerEvent): void {
    this.backdropPress = event.button === 0 && this.outside(event);
  }

  protected onClick(event: MouseEvent): void {
    if (this.backdropPress && this.outside(event) && !this.busy()) this.close();
    this.backdropPress = false;
  }

  private outside(event: MouseEvent): boolean {
    if (event.target !== this.panel) return false;
    const box = this.panel.getBoundingClientRect();
    return (
      event.clientX < box.left ||
      event.clientX >= box.right ||
      event.clientY < box.top ||
      event.clientY >= box.bottom
    );
  }

  close(result = ''): void {
    const panel = this.panel;
    if (!panel.open || panel.hasAttribute('data-closing')) return;

    // Keep the native focus boundary and scrim until the surface is gone.
    panel.setAttribute('data-closing', '');
    panel.inert = true;
    const finish = () => {
      panel.inert = false;
      panel.close(result);
      panel.removeAttribute('data-closing');
    };
    const transitions = (panel.getAnimations?.() ?? []).filter(
      (animation) => animation instanceof CSSTransition,
    );
    if (!transitions.length) {
      finish();
      return;
    }
    void Promise.allSettled(transitions.map((a) => a.finished)).then(finish);
  }
}
