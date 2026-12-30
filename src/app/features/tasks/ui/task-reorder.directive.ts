import {
  DestroyRef,
  Directive,
  ElementRef,
  HostListener,
  inject,
  input,
  output,
} from '@angular/core';
import type { Task } from '../../../core/domain/workspace-records';

@Directive({ selector: 'button[appTaskReorder]' })
export class TaskReorderDirective {
  readonly appTaskReorder = input.required<readonly Task[]>();
  readonly index = input.required<number>();
  readonly reorder = output<number>();
  private readonly handle =
    inject<ElementRef<HTMLButtonElement>>(ElementRef).nativeElement;
  private cancel?: () => void;
  private dragged = false;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.cancel?.());
  }

  @HostListener('keydown', ['$event'])
  key(event: KeyboardEvent) {
    if (event.key === 'Escape' && this.cancel) {
      event.preventDefault();
      this.cancel();
      return;
    }
    if (event.altKey || event.metaKey || event.ctrlKey || this.cancel) return;
    const last = this.appTaskReorder().length - 1;
    const index = this.index();
    const targets: Record<string, number> = {
      ArrowDown: index + 1,
      ArrowUp: index - 1,
      Home: 0,
      End: last,
    };
    const target = targets[event.key];
    if (target === undefined) return;
    event.preventDefault();
    if (target >= 0 && target <= last && target !== index)
      this.reorder.emit(target - index);
  }

  @HostListener('click', ['$event'])
  click(event: MouseEvent) {
    if (event.detail && this.dragged) {
      event.preventDefault();
      event.stopPropagation();
    }
    this.dragged = false;
  }

  @HostListener('pointerdown', ['$event'])
  start(event: PointerEvent) {
    if (
      !event.isPrimary ||
      this.handle.getAttribute('aria-disabled') === 'true' ||
      event.button !== 0 ||
      this.cancel
    )
      return;
    this.dragged = false;
    const button = this.handle;
    const row = button.closest('li');
    const list = row?.parentElement;
    if (!list || !row) return;
    const snapshot = this.appTaskReorder();
    const source = this.index();
    const rows = Array.from(list.children) as HTMLElement[];
    const start = event.clientY;
    const origin = row.getBoundingClientRect().top;
    let shiftY = 0;
    let y = start;
    let destination = source;
    let frame = 0;
    const listeners = new AbortController();
    const options = { signal: listeners.signal };
    let committing = false;
    const stop = () => {
      listeners.abort();
      cancelAnimationFrame(frame);
      this.cancel = undefined;
      if (button.hasPointerCapture(event.pointerId))
        button.releasePointerCapture(event.pointerId);
      list.classList.remove('sorting');
      row.classList.remove('dragging');
      if (!committing) {
        for (const item of rows) item.style.removeProperty('translate');
      }
    };
    this.cancel = stop;
    const update = () => {
      if (
        !row.isConnected ||
        !row.offsetHeight ||
        button.getAttribute('aria-disabled') === 'true' ||
        this.appTaskReorder() !== snapshot
      ) {
        stop();
        return;
      }
      const top = row.getBoundingClientRect().top - shiftY;
      const distance = y - start + origin - top;
      const center = top + distance + row.offsetHeight / 2;
      let target = source;
      for (let i = 0; i < rows.length; i++) {
        const mid =
          top + rows[i].offsetTop - row.offsetTop + rows[i].offsetHeight / 2;
        if (i < source && center < mid) target = Math.min(target, i);
        if (i > source && center > mid) target = i;
      }
      if (target !== destination) {
        destination = target;
        rows.forEach((item, i) => {
          if (i === source) return;
          const shift =
            i >= target && i < source
              ? row.offsetHeight
              : i <= target && i > source
                ? -row.offsetHeight
                : 0;
          item.style.translate = '0px ' + shift + 'px';
        });
      }
      shiftY = distance;
      row.style.translate = '0px ' + distance + 'px';
    };
    const scroll = () => {
      if (!this.cancel) return;
      const edge = window.innerHeight - (window.innerWidth < 768 ? 92 : 48);
      const speed = Math.min(
        16,
        Math.max(-16, y < 60 ? (y - 60) / 3 : y > edge ? (y - edge) / 3 : 0),
      );
      if (speed) window.scrollBy({ top: speed, behavior: 'instant' });
      update();
      if (!listeners.signal.aborted) frame = requestAnimationFrame(scroll);
    };
    button.setPointerCapture(event.pointerId);
    button.addEventListener(
      'pointermove',
      (e) => {
        if (e.pointerId !== event.pointerId) return;
        y = e.clientY;
        if (!this.dragged && Math.abs(y - start) >= 5) {
          this.dragged = true;
          row.classList.add('dragging');
          list.classList.add('sorting');
          frame = requestAnimationFrame(scroll);
        }
      },
      options,
    );
    button.addEventListener(
      'pointerup',
      (e) => {
        if (e.pointerId !== event.pointerId) return;
        y = e.clientY;
        if (this.dragged) update();
        if (!this.cancel) return;
        committing = this.dragged && destination !== source;
        stop();
        if (committing) this.reorder.emit(destination - source);
      },
      options,
    );
    for (const type of ['pointercancel', 'lostpointercapture'])
      button.addEventListener(type, stop, options);
    window.addEventListener('blur', stop, options);
    window.addEventListener(
      'keydown',
      (e) => {
        if (!this.dragged) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        if (e.key === 'Escape') stop();
      },
      { ...options, capture: true },
    );
  }
}
