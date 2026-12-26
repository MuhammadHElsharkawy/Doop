import { isIsoInstant, isLocalDate, toIsoInstant } from '../clock/local-date';
import { recordValidators } from '../persistence/record-validation';
import type { ActiveSession, PomodoroCycle } from '../domain/workspace-records';
import type { Witness } from './candidate-layout';
import type { Mixed } from './mixed-contract';

export const focusKey = 'focus-runtime:1';
export function timerCycle(
  data: Mixed['extensions']['focusCycle'],
): PomodoroCycle | undefined {
  if (!data) return;
  const pending = data.pendingBreak;
  if (pending !== null && pending !== 'short' && pending !== 'long')
    throw new Error('Unsupported pending break.');
  return {
    id: 'cycle',
    completedFocusSessions: data.completedFocusSessions,
    pendingBreak: pending,
  };
}
export type Segment =
  Mixed['extensions']['focusEvidence'][number]['segments'][number];
export type Runtime = {
  version: 1;
  incarnation: string;
  generation: number;
  revision: string;
  owner: string;
  active: ActiveSession | null;
  segments: Segment[];
  queued: string | null;
  uncertain: boolean;
};

const shape = (value: unknown, keys: string[]) =>
  !!value &&
  typeof value === 'object' &&
  Object.keys(value).length === keys.length &&
  keys.every((key) => Object.hasOwn(value, key));
const id = (value: unknown): value is string =>
  typeof value === 'string' && /^[a-f0-9-]{36}$/.test(value);
export const breakActive = (active: ActiveSession) =>
  active.type === 'short-break' || active.type === 'long-break';
export const segmentLimit = 1024;
export const focusedMs = (segments: Segment[]) =>
  segments.reduce((total, span) => total + span.focusedMs, 0);

function segmentDate(wall: number, offset: number) {
  return new Date(wall - offset * 60_000).toISOString().slice(0, 10);
}

export function validRuntime(
  value: unknown,
  witness: Witness,
): value is Runtime {
  if (
    !shape(value, [
      'version',
      'incarnation',
      'generation',
      'revision',
      'owner',
      'active',
      'segments',
      'queued',
      'uncertain',
    ])
  )
    return false;
  const row = value as Runtime;
  if (
    row.version !== 1 ||
    row.incarnation !== witness.incarnation ||
    row.generation !== witness.generation ||
    !id(row.owner) ||
    !id(row.revision) ||
    (row.queued !== null &&
      (typeof row.queued !== 'string' ||
        !row.queued.trim() ||
        row.queued.length > 16_384)) ||
    typeof row.uncertain !== 'boolean' ||
    !Array.isArray(row.segments) ||
    row.segments.length > segmentLimit ||
    (row.active !== null &&
      (!recordValidators.activeSession(row.active) || !row.active.timing))
  )
    return false;
  if (!row.active) return !row.segments.length && !row.uncertain;
  const active = row.active;
  const timing = active.timing!;
  if (row.uncertain && active.status !== 'paused') return false;
  if (breakActive(active)) return !row.segments.length;
  const end =
    active.status === 'running'
      ? Date.parse(active.resumedAt!) + timing.elapsedAtAnchorMs
      : Date.parse(timing.pausedAt!);
  return (
    Number.isFinite(end) &&
    row.segments.every((span, i) => {
      if (
        !shape(span, ['from', 'until', 'focusedMs', 'date', 'offsetMinutes']) ||
        !isIsoInstant(span.from) ||
        !isIsoInstant(span.until) ||
        !isLocalDate(span.date) ||
        !Number.isInteger(span.offsetMinutes) ||
        Math.abs(span.offsetMinutes) > 840
      )
        return false;
      const from = Date.parse(span.from);
      const until = Date.parse(span.until);
      return (
        span.from >= active.startedAt &&
        until <= end &&
        until > from &&
        span.focusedMs === until - from &&
        segmentDate(from, span.offsetMinutes) === span.date &&
        segmentDate(until - 1, span.offsetMinutes) === span.date &&
        (!i || row.segments[i - 1].until <= span.from)
      );
    }) &&
    focusedMs(row.segments) ===
      active.accumulatedActiveMs +
        (active.status === 'running' ? timing.elapsedAtAnchorMs : 0)
  );
}

export function appendSpans(
  previous: Segment[],
  from: number,
  until: number,
  zone?: Pick<
    NonNullable<ActiveSession['timing']>,
    'timeZone' | 'offsetMinutes'
  >,
): Segment[] {
  const formatter = zone?.timeZone
    ? new Intl.DateTimeFormat('en-US', {
        timeZone: zone.timeZone,
        timeZoneName: 'longOffset',
      })
    : undefined;
  const offsetAt = (wall: number) => {
    if (!zone) return new Date(wall).getTimezoneOffset() || 0;
    const offset = formatter
      ?.formatToParts(wall)
      .find(({ type }) => type === 'timeZoneName')?.value;
    if (offset === 'GMT') return 0;
    const match = /^GMT([+-])(\d\d):(\d\d)$/.exec(offset ?? '');
    return match
      ? (match[1] === '+' ? -1 : 1) * (Number(match[2]) * 60 + Number(match[3]))
      : zone.offsetMinutes;
  };
  const spans = previous.slice();
  while (from < until) {
    const offsetMinutes = offsetAt(from) || 0;
    const date = segmentDate(from, offsetMinutes);
    const midnight = Date.parse(date) + 86_400_000 + offsetMinutes * 60_000;
    let end = Math.min(midnight, until);
    if (offsetAt(end - 1) !== offsetMinutes) {
      let low = from + 1;
      let high = end - 1;
      while (low < high) {
        const middle = Math.floor((low + high) / 2);
        if (offsetAt(middle) === offsetMinutes) low = middle + 1;
        else high = middle;
      }
      end = low;
    }
    const start = toIsoInstant(new Date(from));
    const finish = toIsoInstant(new Date(end));
    const last = spans.at(-1);
    if (
      last &&
      last.until === start &&
      last.date === date &&
      last.offsetMinutes === offsetMinutes
    )
      spans[spans.length - 1] = {
        ...last,
        until: finish,
        focusedMs: last.focusedMs + end - from,
      };
    else
      spans.push({
        from: start,
        until: finish,
        focusedMs: end - from,
        date: date as Segment['date'],
        offsetMinutes,
      });
    if (spans.length > segmentLimit)
      throw new Error(
        'Timing evidence limit reached. Stop and save the verified time.',
      );
    from = end;
  }
  return spans;
}
