import type { AnimationCallbackEvent } from '@angular/core';

const durations = {
  toastIn: 200,
  toastOut: 150,
  rowIn: 220,
  rowOut: 200,
  receipt: 200,
  check: 180,
  progress: 300,
};

function play(element: Element, frames: Keyframe[], duration: number) {
  if (
    !element.animate ||
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  )
    return;
  return element.animate(frames, {
    duration,
    easing: 'cubic-bezier(0.2, 0, 0, 1)',
  });
}

function fold(element: HTMLElement, entering: boolean, duration: number) {
  // Measure wrapped rows at their natural height. Clip only during the fold.
  const style = getComputedStyle(element);
  const collapsed = {
    height: '0px',
    opacity: 0,
    paddingBlock: '0px',
    borderBlockEndWidth: '0px',
  };
  const expanded = {
    height: style.height,
    opacity: 1,
    paddingBlock: style.paddingBlock,
    borderBlockEndWidth: style.borderBlockEndWidth,
  };
  const frames = entering ? [collapsed, expanded] : [expanded, collapsed];
  return play(
    element,
    frames.map((frame) => ({ ...frame, minHeight: '0px', overflow: 'clip' })),
    duration,
  );
}

function finish(event: AnimationCallbackEvent, animation?: Animation) {
  if (!animation) {
    event.animationComplete();
    return;
  }
  animation.finished.then(
    () => event.animationComplete(),
    () => event.animationComplete(),
  );
}

export function animateReceipt(
  event: AnimationCallbackEvent,
  entering: boolean,
) {
  const row = event.target as HTMLElement;
  if (!entering) row.inert = true;
  finish(event, fold(row, entering, durations.receipt));
}

export function collapseTask(event: AnimationCallbackEvent) {
  const row = event.target as HTMLElement;
  row.inert = true;
  const animation = fold(row, false, durations.rowOut);
  finish(event, animation);
  return animation;
}

export function revealRow(
  host: HTMLElement,
  kind: 'task' | 'habit',
  id: string,
) {
  const row = host.querySelector<HTMLElement>(
    `[data-${kind}-row="${CSS.escape(id)}"]:not([inert])`,
  );
  if (row) fold(row, true, durations.rowIn);
}

export function animateToast(event: AnimationCallbackEvent, entering: boolean) {
  const frames = entering
    ? [
        { opacity: 0, transform: 'translateY(0.375rem)' },
        { opacity: 1, transform: 'translateY(0)' },
      ]
    : [{ opacity: 1 }, { opacity: 0 }];
  finish(
    event,
    play(
      event.target as HTMLElement,
      frames,
      entering ? durations.toastIn : durations.toastOut,
    ),
  );
}

export function animateCheck(trigger: HTMLElement) {
  const circle = trigger.querySelector('.habit-track-circle');
  if (circle)
    play(
      circle,
      [{ transform: 'scale(0.9)' }, { transform: 'scale(1)' }],
      durations.check,
    );
}

export function animateProgress(
  trigger: HTMLElement,
  previous: number,
  current: number,
) {
  const ring = trigger.querySelector('.measurement-value');
  if (!ring || previous === current) return;
  const svg = ring.closest('svg');
  if (svg?.classList.contains('covered'))
    play(
      svg,
      [{ opacity: 1 }, { opacity: 1, offset: 0.8 }, { opacity: 0 }],
      durations.progress,
    );
  play(
    ring,
    [
      { opacity: previous === 0 ? 0 : 1, strokeDasharray: previous + ' 1' },
      { opacity: current === 0 ? 0 : 1, strokeDasharray: current + ' 1' },
    ],
    durations.progress,
  );
}
