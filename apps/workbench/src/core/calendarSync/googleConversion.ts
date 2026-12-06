import { z } from 'zod';
import { isCalendarDate } from '../bullets/date.js';
import { validateEventInput } from '../schedule/event.js';
import { allDayFromRemote, timedToRemote } from './model.js';

export type ConversionReason =
  | 'PROJECTION'
  | 'TEXT_NORMALIZATION'
  | 'RECURRENCE'
  | 'TIME_FORM'
  | 'TIME_VALUE'
  | 'TIME_ROUNDTRIP'
  | 'DATE_RANGE'
  | 'DOMAIN_VALIDATION';
export class GoogleConversionError extends Error {
  constructor(readonly reason: ConversionReason) {
    super(reason);
  }
}
function checked<T>(reason: ConversionReason, fn: () => T): T {
  try {
    return fn();
  } catch {
    throw new GoogleConversionError(reason);
  }
}

// A deliberately narrow projection: callers must reject unrepresented Google fields first.
const endpoint = z
  .object({ date: z.string().optional(), dateTime: z.string().optional() })
  .strict();
const googleEvent = z
  .object({
    summary: z.string(),
    location: z.string().optional(),
    description: z.string().optional(),
    start: endpoint,
    end: endpoint,
    recurrence: z.array(z.string()).optional(),
    recurringEventId: z.string().optional(),
    originalStartTime: z.unknown().optional(),
  })
  .strict();

function localMinute(value: string, timeZone: string): { date: string; time: string; iso: string } {
  const match =
    /^(\d{4}-\d{2}-\d{2})T([01]\d|2[0-3]):([0-5]\d):00(?:\.0+)?(Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/u.exec(
      value,
    );
  if (!match || !isCalendarDate(match[1] ?? '')) throw new Error('unsupported RFC3339 time');
  const millis = Date.parse(value);
  if (!Number.isFinite(millis)) throw new Error('invalid RFC3339 time');
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
  const parts = Object.fromEntries(
    formatter.formatToParts(millis).map((part) => [part.type, part.value]),
  );
  if (parts.second !== '00') throw new Error('unrepresentable seconds');
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    time: `${parts.hour}:${parts.minute}`,
    iso: new Date(millis).toISOString(),
  };
}

export function fromGoogleEvent(input: unknown, timeZone: string) {
  const event = checked('PROJECTION', () => googleEvent.parse(input));
  if (
    event.summary !== event.summary.trim() ||
    (event.location !== undefined && event.location !== event.location.trim())
  )
    throw new GoogleConversionError('TEXT_NORMALIZATION');
  new Intl.DateTimeFormat('en', { timeZone });
  if (
    event.recurrence !== undefined ||
    event.recurringEventId !== undefined ||
    event.originalStartTime !== undefined
  )
    throw new GoogleConversionError('RECURRENCE');
  const common = {
    title: event.summary,
    ...(event.location === undefined ? {} : { location: event.location }),
    notes: event.description ?? '',
  };
  if (
    event.start.date !== undefined &&
    event.end.date !== undefined &&
    event.start.dateTime === undefined &&
    event.end.dateTime === undefined
  ) {
    if (event.start.date.slice(0, 4) < '0100' || event.end.date.slice(0, 4) < '0100')
      throw new GoogleConversionError('DATE_RANGE');
    const startDate = event.start.date;
    const endDate = event.end.date;
    const range = checked('DATE_RANGE', () => allDayFromRemote(startDate, endDate));
    return checked('DOMAIN_VALIDATION', () =>
      validateEventInput({
        ...common,
        date: range.start,
        ...(range.end === range.start ? {} : { endDate: range.end }),
      }),
    );
  }
  if (
    event.start.dateTime === undefined ||
    event.end.dateTime === undefined ||
    event.start.date !== undefined ||
    event.end.date !== undefined
  )
    throw new GoogleConversionError('TIME_FORM');
  const startDateTime = event.start.dateTime;
  const endDateTime = event.end.dateTime;
  const start = checked('TIME_VALUE', () => localMinute(startDateTime, timeZone));
  const end = checked('TIME_VALUE', () => localMinute(endDateTime, timeZone));
  const roundTrip = checked('TIME_ROUNDTRIP', () =>
    timedToRemote(start.date, start.time, end.date, end.time, timeZone),
  );
  if (roundTrip.start !== start.iso || roundTrip.end !== end.iso)
    throw new GoogleConversionError('TIME_ROUNDTRIP');
  return checked('DOMAIN_VALIDATION', () =>
    validateEventInput({
      ...common,
      date: start.date,
      ...(end.date === start.date ? {} : { endDate: end.date }),
      time: start.time,
      endTime: end.time,
    }),
  );
}
