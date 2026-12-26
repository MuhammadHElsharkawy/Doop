import type { LocalDate } from '../clock/local-date';
import type { FocusSession } from './workspace-records';
import type { Segment } from '../workspace-v6/focus-contract';

export type FocusEvidence = ReadonlyMap<string, readonly Segment[]>;

export function focusTimeOnDates(
  sessions: readonly FocusSession[],
  evidence: FocusEvidence,
  add: (date: LocalDate, milliseconds: number, verified: boolean) => void,
) {
  for (const session of sessions) {
    if (session.type === 'stopwatch' && !countsTowardFocusedTime(session))
      continue;
    const segments = evidence.get(session.id);
    if (segments) {
      for (const span of segments) add(span.date, span.focusedMs, true);
    } else if (countsTowardFocusedTime(session)) {
      add(
        session.completionLocalDate,
        session.actualDurationSeconds * 1000,
        false,
      );
    }
  }
}

export function focusTotals(
  sessions: readonly FocusSession[],
  evidence: FocusEvidence,
  from: LocalDate,
  through: LocalDate = from,
) {
  let verifiedMs = 0;
  let legacySeconds = 0;
  let completedPomodoros = 0;
  const includes = (date: LocalDate) => from <= date && date <= through;
  focusTimeOnDates(sessions, evidence, (date, milliseconds, verified) => {
    if (!includes(date)) return;
    if (verified) verifiedMs += milliseconds;
    else legacySeconds += milliseconds / 1000;
  });
  for (const session of sessions) {
    const endedInRange = includes(session.completionLocalDate);
    if (
      endedInRange &&
      session.type === 'timer' &&
      session.status === 'completed'
    )
      completedPomodoros++;
  }
  return {
    seconds: verifiedMs / 1000 + legacySeconds,
    verifiedMs,
    legacySeconds,
    completedPomodoros,
  };
}

export const defaultDailyFocusGoal = 6;

export function countsTowardFocus(session: FocusSession): boolean {
  return session.status === 'completed';
}

export function countsTowardFocusedTime(session: FocusSession): boolean {
  return (
    countsTowardFocus(session) &&
    (session.type !== 'stopwatch' || session.actualDurationSeconds >= 60)
  );
}

export function dailyFocus(sessions: readonly FocusSession[], date: LocalDate) {
  let count = 0;
  let seconds = 0;
  for (const session of sessions) {
    if (session.completionLocalDate === date && countsTowardFocus(session)) {
      count++;
      if (countsTowardFocusedTime(session))
        seconds += session.actualDurationSeconds;
    }
  }
  return { count, seconds };
}

export function selectFocusHistory(
  sessions: readonly FocusSession[],
  date: LocalDate | null,
): FocusSession[] {
  return sessions
    .filter((session) => date === null || session.completionLocalDate === date)
    .sort(
      (a, b) => b.endedAt.localeCompare(a.endedAt) || a.id.localeCompare(b.id),
    );
}
