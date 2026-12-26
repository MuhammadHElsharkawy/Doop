import { describe, expect, it } from 'vitest';
import { isLocalDate, toIsoInstant, toLocalDate } from '../clock/local-date';
import type { FocusSession } from './workspace-records';
import { dailyFocus, focusTotals, selectFocusHistory } from './focus-metrics';
import { appendSpans } from '../workspace-v6/focus-contract';

const day = toLocalDate(new Date(2026, 10, 23, 0));
const prior = toLocalDate(new Date(2026, 10, 22, 0));
function isDate(date: string) {
  if (!isLocalDate(date)) throw new Error('Invalid fixture date');
  return date;
}
const session: FocusSession = {
  id: 'timer',
  type: 'timer',
  status: 'completed',
  taskId: null,
  taskTitleSnapshot: null,
  startedAt: toIsoInstant(new Date('2026-11-22T20:40:00.000Z')),
  endedAt: toIsoInstant(new Date('2026-11-22T21:05:00.000Z')),
  completionLocalDate: day,
  completionTimezoneOffsetMinutes: -180,
  actualDurationSeconds: 1500,
  plannedDurationSeconds: 1500,
};

describe('focus history and daily totals', () => {
  it('allocates active intervals across multiple dates and preserves legacy aggregate limits', () => {
    const utc = { timeZone: 'UTC', offsetMinutes: 0 };
    const before = isDate('2026-11-22');
    const after = isDate('2026-11-24');
    const spans = appendSpans(
      [],
      Date.parse('2026-11-22T23:40Z'),
      Date.parse('2026-11-23T00:10Z'),
      utc,
    );
    const segments = appendSpans(
      spans,
      Date.parse('2026-11-24T09:00Z'),
      Date.parse('2026-11-24T09:20Z'),
      utc,
    );
    const interrupted = {
      ...session,
      status: 'partial' as const,
      actualDurationSeconds: 3000,
    };
    const watch = {
      ...session,
      id: 'watch',
      type: 'stopwatch' as const,
      actualDurationSeconds: 3000,
    };
    const evidence = new Map([
      [interrupted.id, segments],
      [watch.id, segments],
    ]);
    const legacy = { ...session, id: 'legacy', completionLocalDate: after };
    const legacyPartial = {
      ...interrupted,
      id: 'legacy-stop',
      completionLocalDate: after,
    };
    expect(focusTotals([interrupted, watch], evidence, before)).toMatchObject({
      verifiedMs: 2_400_000,
      completedPomodoros: 0,
    });
    expect(
      focusTotals([interrupted, watch, legacy, legacyPartial], evidence, after),
    ).toEqual({
      verifiedMs: 2_400_000,
      legacySeconds: 1500,
      seconds: 3900,
      completedPomodoros: 1,
    });
    expect(focusTotals([interrupted], evidence, before, after).seconds).toBe(
      3000,
    );
  });

  it.each([
    ['2026-03-08T06:30Z', '2026-03-08T07:30Z', 300, 240],
    ['2026-11-01T05:30Z', '2026-11-01T06:30Z', 240, 300],
  ])(
    'splits an hour at the recorded daylight-saving boundary %s',
    (from, until, first, second) => {
      const segments = appendSpans([], Date.parse(from), Date.parse(until), {
        timeZone: 'America/New_York',
        offsetMinutes: first,
      });
      expect(
        segments.map((span) => [span.offsetMinutes, span.focusedMs]),
      ).toEqual([
        [first, 1_800_000],
        [second, 1_800_000],
      ]);
      expect(segments[0].date).toBe(segments[1].date);
    },
  );

  it('writes a portable positive zero for a zero timezone offset', () => {
    const start = Date.parse('2026-12-19T00:00:00Z');
    const [segment] = appendSpans([], start, start + 1000, {
      timeZone: null,
      offsetMinutes: -0,
    });
    expect(Object.is(segment.offsetMinutes, -0)).toBe(false);
  });
  it('uses the stored local completion day and includes the full duration only when eligible', () => {
    const sessions: FocusSession[] = [
      session,
      {
        ...session,
        id: 'partial',
        status: 'partial',
        actualDurationSeconds: 22,
      },
      {
        ...session,
        id: 'stopwatch',
        type: 'stopwatch',
        plannedDurationSeconds: null,
        actualDurationSeconds: 34,
      },
      { ...session, id: 'prior', completionLocalDate: prior },
    ];
    expect(dailyFocus(sessions, day)).toEqual({ count: 2, seconds: 1500 });
    expect(dailyFocus(sessions, prior)).toEqual({ count: 1, seconds: 1500 });
    expect(
      dailyFocus(
        sessions.filter((row) => row.id !== 'timer'),
        day,
      ),
    ).toEqual({ count: 1, seconds: 0 });
  });

  it('filters by recorded day and sorts by end time, including partials', () => {
    const later = {
      ...session,
      id: 'partial',
      status: 'partial' as const,
      endedAt: toIsoInstant(new Date('2026-11-22T21:06:00.000Z')),
    };
    const otherDay = { ...session, id: 'prior', completionLocalDate: prior };
    const sessions = [session, later, otherDay];
    expect(selectFocusHistory(sessions, day)).toEqual([later, session]);
    expect(selectFocusHistory(sessions, null)).toHaveLength(3);
    expect(sessions[0]).toBe(session);
  });
});
