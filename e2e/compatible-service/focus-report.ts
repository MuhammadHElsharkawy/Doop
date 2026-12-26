import { countsTowardFocusedTime } from '../../src/app/core/domain/focus-metrics';
import type { Mixed } from '../read-only-recovery/mixed-contract';

export function focusRollup(model: Mixed, from: string, through: string) {
  const timing = new Map(
    model.extensions.focusEvidence.map((row) => [row.sessionId, row.segments]),
  );
  const deleted = new Set(
    model.extensions.focusTombstones.map((row) => row.sessionId),
  );
  const includes = (date: string) => from <= date && date <= through;
  let milliseconds = 0;
  let pomodoros = 0;
  for (const row of model.base.sessions) {
    if (deleted.has(row.id)) continue;
    const segments = timing.get(row.id);
    const endedInRange = includes(row.completionLocalDate);
    if (endedInRange && row.type === 'timer' && row.status === 'completed')
      pomodoros++;
    if (segments) {
      for (const span of segments)
        if (includes(span.date)) milliseconds += span.focusedMs;
    } else if (endedInRange && countsTowardFocusedTime(row)) {
      milliseconds += row.actualDurationSeconds * 1000;
    }
  }
  return { seconds: milliseconds / 1000, pomodoros };
}
