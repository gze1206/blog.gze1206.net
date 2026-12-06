import { isCalendarDate } from '../bullets/date.js';
import { addDays } from '../schedule/days.js';
import { TransientError, CursorExpiredError } from './remote.js';

/** Minimal payload for the isolated model; production mapping needs a complete ownership contract. */
export interface Snapshot {
  readonly title: string;
  readonly date?: string | undefined;
  readonly endDate?: string | undefined;
  readonly time?: string | undefined;
  readonly endTime?: string | undefined;
  readonly location?: string | undefined;
  readonly notes?: string | undefined;
}
export type Change = { readonly id: string; readonly value: Snapshot | null };
export interface Page {
  readonly changes: readonly Change[];
  readonly nextPage?: string;
  readonly nextCursor?: string;
}
export interface CalendarRemote {
  list(cursor: string | null, page: string | null): Promise<Page>;
}

function dates(start: string, end: string): void {
  if (!isCalendarDate(start) || !isCalendarDate(end) || end < start)
    throw new Error('invalid date range');
}
export function allDayToRemote(start: string, end: string) {
  dates(start, end);
  const exclusive = addDays(end, 1);
  if (!isCalendarDate(exclusive)) throw new Error('end out of range');
  return { start, end: exclusive };
}
export function allDayFromRemote(start: string, end: string) {
  dates(start, end);
  if (end === start) throw new Error('empty range');
  return { start, end: addDays(end, -1) };
}

/** Reject ambiguous and nonexistent local minutes; never infer the host time zone. */
function instant(date: string, time: string, zone: string): string {
  if (!isCalendarDate(date) || !/^(?:[01]\d|2[0-3]):[0-5]\d$/u.test(time))
    throw new Error('invalid local time');
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
  const target = `${date} ${time}`;
  const center = Date.parse(`${date}T${time}:00Z`);
  const matches: number[] = [];
  for (let offset = -14 * 60; offset <= 14 * 60; offset++) {
    const candidate = center + offset * 60_000;
    const parts = Object.fromEntries(
      formatter.formatToParts(candidate).map((p) => [p.type, p.value]),
    );
    if (
      `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}` === target &&
      parts.second === '00'
    )
      matches.push(candidate);
  }
  const match = matches[0];
  if (matches.length !== 1 || match === undefined)
    throw new Error('ambiguous or nonexistent local time');
  return new Date(match).toISOString();
}
export function timedToRemote(
  startDate: string,
  startTime: string,
  endDate: string,
  endTime: string,
  zone: string,
) {
  dates(startDate, endDate);
  const start = instant(startDate, startTime, zone);
  const end = instant(endDate, endTime, zone);
  if (end <= start) throw new Error('end must follow start');
  return { start, end };
}
function equal(a: Snapshot | null, b: Snapshot | null): boolean {
  return a === null
    ? b === null
    : b !== null &&
        (['title', 'date', 'endDate', 'time', 'endTime', 'location', 'notes'] as const).every(
          (key) => a[key] === b[key],
        );
}
export function planChange(base: Snapshot | null, local: Snapshot | null, remote: Snapshot | null) {
  if (equal(local, remote)) return { kind: 'unchanged' } as const;
  if (equal(base, remote)) return { kind: 'push', value: local } as const;
  if (equal(base, local)) return { kind: 'pull', value: remote } as const;
  return { kind: 'conflict' } as const;
}
export function stableRemoteId(localId: string): string {
  if (!/^[0-7][0-9A-HJKMNP-TV-Z]{25}$/u.test(localId)) throw new Error('invalid local id');
  return [...new TextEncoder().encode(localId)]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}
export async function retry<T>(operation: () => Promise<T>, maxAttempts: number): Promise<T> {
  if (!Number.isSafeInteger(maxAttempts) || maxAttempts < 1) throw new Error('invalid attempts');
  for (let attempt = 1; ; attempt++) {
    try {
      return await operation();
    } catch (error) {
      if (!(error instanceof TransientError) || attempt >= maxAttempts) throw error;
    }
  }
}
export async function collectChanges(remote: CalendarRemote, cursor: string | null) {
  async function collect(token: string | null) {
    const changes: Change[] = [];
    let page: string | null = null;
    const seen = new Set<string>();
    for (;;) {
      const result = await remote.list(token, page);
      changes.push(...result.changes);
      page = result.nextPage ?? null;
      if (page !== null) {
        if (seen.has(page)) throw new Error('repeated page');
        seen.add(page);
      } else {
        if (!result.nextCursor) throw new Error('missing final cursor');
        return { changes, cursor: result.nextCursor };
      }
    }
  }
  try {
    return {
      kind: cursor === null ? ('full' as const) : ('incremental' as const),
      ...(await collect(cursor)),
    };
  } catch (error) {
    if (!(error instanceof CursorExpiredError) || cursor === null) throw error;
    return { kind: 'full' as const, ...(await collect(null)) };
  }
}
