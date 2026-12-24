import {
  fromGoogleEvent,
  GoogleConversionError,
  type ConversionReason,
} from '../../core/calendarSync/googleConversion.js';
import { allDayToRemote, stableRemoteId, timedToRemote } from '../../core/calendarSync/model.js';
import { CursorExpiredError } from '../../core/calendarSync/remote.js';
import { validateEventInput, type ScheduleEventInput } from '../../core/schedule/event.js';

const ORIGIN = 'https://www.googleapis.com/calendar/v3/calendars/';
export const GOOGLE_CALENDAR_SCOPE = 'https://www.googleapis.com/auth/calendar.app.created';
type ErrorKind =
  | 'transient'
  | 'network'
  | 'rate_limit'
  | 'conflict'
  | 'gone'
  | 'not_found'
  | 'unauthorized'
  | 'remote'
  | 'invalid_response';
export class GoogleCalendarError extends Error {
  constructor(
    readonly kind: ErrorKind,
    readonly retryAfterSeconds?: number,
  ) {
    super(`Google Calendar ${kind}`);
    this.name = 'GoogleCalendarError';
  }
}
type Fetch = (url: string, init?: RequestInit) => Promise<Response>;
export type ShapeReason =
  | 'RECURRENCE'
  | 'STATUS'
  | 'SEMANTICS'
  | 'EVENT_TYPE'
  | 'VERSION'
  | 'ENDPOINT'
  | 'TIME_ZONE'
  | 'CONVERSION'
  | ConversionReason;
type Item =
  | { kind: 'event'; id: string; etag: string; event: ScheduleEventInput; owner?: string }
  | { kind: 'cancelled'; id: string; recurring: 'unknown' }
  | { kind: 'unsupported'; id: string; reason: ShapeReason };
export interface GoogleCalendarOptions {
  readonly calendarId: string;
  readonly accessToken: () => Promise<string>;
  readonly fetch: Fetch;
  readonly timeZone: string;
  readonly allowMinimalTombstones?: boolean;
}
const benign = new Set([
  'id',
  'etag',
  'status',
  'summary',
  'location',
  'description',
  'start',
  'end',
  'kind',
  'created',
  'updated',
  'htmlLink',
  'creator',
  'organizer',
  'iCalUID',
  'sequence',
  'reminders',
  'eventType',
  'extendedProperties',
]);
function object(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}
function id(value: string): string {
  if (!/^[A-Za-z0-9_-]{1,1024}$/u.test(value)) throw new Error('invalid event id');
  return value;
}
function etag(value: string): string {
  if (!/^"[\x21\x23-\x7e]+"$/u.test(value)) throw new Error('invalid etag');
  return value;
}
function tokenValue(value: string | null): void {
  if (value !== null && (value.length === 0 || value.length > 8192))
    throw new Error('invalid cursor');
}
function endpoint(value: unknown, zone: string): object {
  const fields = object(value);
  if (!fields || Object.keys(fields).some((key) => !['date', 'dateTime', 'timeZone'].includes(key)))
    throw new GoogleConversionError('PROJECTION');
  if (fields.timeZone !== undefined) {
    if (typeof fields.timeZone !== 'string' || /^[+-]/u.test(fields.timeZone))
      throw new GoogleConversionError('TIME_VALUE');
    let canonical: string;
    try {
      canonical = new Intl.DateTimeFormat('en', { timeZone: fields.timeZone }).resolvedOptions()
        .timeZone;
    } catch {
      throw new GoogleConversionError('TIME_VALUE');
    }
    const target = new Intl.DateTimeFormat('en', { timeZone: zone }).resolvedOptions().timeZone;
    if (
      canonical !== target &&
      !(typeof fields.date === 'string' && fields.dateTime === undefined) &&
      (typeof fields.dateTime !== 'string' || !/(?:Z|[+-]\d{2}:\d{2})$/u.test(fields.dateTime))
    )
      throw new GoogleConversionError('TIME_VALUE');
  }
  return {
    ...(fields.date === undefined ? {} : { date: fields.date }),
    ...(fields.dateTime === undefined ? {} : { dateTime: fields.dateTime }),
  };
}
function classify(value: unknown, zone: string): Item {
  const item = object(value);
  if (!item || typeof item.id !== 'string') throw new GoogleCalendarError('invalid_response');
  let itemId: string;
  try {
    itemId = id(item.id);
  } catch {
    throw new GoogleCalendarError('invalid_response');
  }
  if (
    item.recurrence !== undefined ||
    item.recurringEventId !== undefined ||
    item.originalStartTime !== undefined
  )
    return { kind: 'unsupported', id: itemId, reason: 'RECURRENCE' };
  if (item.status === 'cancelled') return { kind: 'cancelled', id: itemId, recurring: 'unknown' };
  if (item.status !== undefined && item.status !== 'confirmed')
    return { kind: 'unsupported', id: itemId, reason: 'STATUS' };
  if (item.eventType !== undefined && item.eventType !== 'default')
    return { kind: 'unsupported', id: itemId, reason: 'EVENT_TYPE' };
  if (Object.keys(item).some((key) => !benign.has(key)))
    return { kind: 'unsupported', id: itemId, reason: 'SEMANTICS' };
  let version: string;
  try {
    if (typeof item.etag !== 'string') throw new Error('missing etag');
    version = etag(item.etag);
  } catch {
    return { kind: 'unsupported', id: itemId, reason: 'VERSION' };
  }
  let start: object;
  let end: object;
  try {
    start = endpoint(item.start, zone);
    end = endpoint(item.end, zone);
  } catch (error) {
    return {
      kind: 'unsupported',
      id: itemId,
      reason:
        error instanceof GoogleConversionError && error.reason === 'TIME_VALUE'
          ? 'TIME_ZONE'
          : 'ENDPOINT',
    };
  }
  try {
    const projected = {
      summary: item.summary,
      ...(item.location === undefined ? {} : { location: item.location }),
      ...(item.description === undefined ? {} : { description: item.description }),
      start,
      end,
    };
    const event = fromGoogleEvent(projected, zone);
    const marker = object(object(item.extendedProperties)?.private)?.workbenchId;
    return {
      kind: 'event',
      id: itemId,
      etag: version,
      event,
      ...(typeof marker === 'string' ? { owner: marker } : {}),
    };
  } catch (error) {
    return {
      kind: 'unsupported',
      id: itemId,
      reason: error instanceof GoogleConversionError ? error.reason : 'CONVERSION',
    };
  }
}
function toGoogle(input: ScheduleEventInput, zone: string) {
  const value = validateEventInput(input);
  if (
    value.title !== input.title ||
    value.location !== input.location ||
    value.date.slice(0, 4) < '0100' ||
    (value.endDate !== undefined && value.endDate.slice(0, 4) < '0100')
  )
    throw new Error('unsupported or lossy event');
  if (value.repeat !== undefined || value.exceptions.length !== 0)
    throw new Error('recurring events are unsupported');
  let start: object;
  let end: object;
  if (value.time === undefined) {
    const range = allDayToRemote(value.date, value.endDate ?? value.date);
    start = { date: range.start };
    end = { date: range.end };
  } else {
    if (value.endTime === undefined) throw new Error('end time required');
    const range = timedToRemote(
      value.date,
      value.time,
      value.endDate ?? value.date,
      value.endTime,
      zone,
    );
    start = { dateTime: range.start, timeZone: zone };
    end = { dateTime: range.end, timeZone: zone };
  }
  return {
    summary: value.title,
    location: value.location ?? null,
    description: value.notes,
    start,
    end,
  };
}
function sameOwned(left: ScheduleEventInput, right: ScheduleEventInput): boolean {
  return (['title', 'date', 'endDate', 'time', 'endTime', 'location', 'notes'] as const).every(
    (key) => left[key] === right[key],
  );
}
export class GoogleCalendarHttp {
  private readonly base: string;
  get calendarId(): string {
    return this.options.calendarId;
  }
  constructor(private readonly options: GoogleCalendarOptions) {
    if (
      !/^[A-Za-z0-9._@-]{1,320}$/u.test(options.calendarId) ||
      options.calendarId.toLowerCase() === 'primary' ||
      options.calendarId === '.' ||
      options.calendarId === '..'
    )
      throw new Error('invalid dedicated calendar id');
    new Intl.DateTimeFormat('en', { timeZone: options.timeZone });
    this.base = `${ORIGIN}${encodeURIComponent(options.calendarId)}/events`;
  }
  async list(syncToken: string | null, pageToken: string | null) {
    tokenValue(syncToken);
    tokenValue(pageToken);
    const url = new URL(this.base);
    url.searchParams.set('showDeleted', 'true');
    url.searchParams.set('singleEvents', 'false');
    if (syncToken !== null) url.searchParams.set('syncToken', syncToken);
    if (pageToken !== null) url.searchParams.set('pageToken', pageToken);
    const response = await this.request(
      url.toString(),
      'GET',
      undefined,
      undefined,
      syncToken !== null,
    );
    const body = object(await this.json(response));
    if (
      !body ||
      !Array.isArray(body.items) ||
      (body.nextPageToken !== undefined && typeof body.nextPageToken !== 'string') ||
      (body.nextSyncToken !== undefined && typeof body.nextSyncToken !== 'string') ||
      (typeof body.nextPageToken === 'string') === (typeof body.nextSyncToken === 'string')
    )
      throw new GoogleCalendarError('invalid_response');
    const nextPageToken = body.nextPageToken as string | undefined;
    const nextSyncToken = body.nextSyncToken as string | undefined;
    tokenValue(nextPageToken ?? null);
    tokenValue(nextSyncToken ?? null);
    return {
      items: body.items.map((item) => {
        const value = object(item);
        if (
          this.options.allowMinimalTombstones &&
          value &&
          Object.keys(value).length === 1 &&
          typeof value.id === 'string'
        ) {
          try {
            return { kind: 'cancelled' as const, id: id(value.id), recurring: 'unknown' as const };
          } catch {
            throw new GoogleCalendarError('invalid_response');
          }
        }
        return classify(item, this.options.timeZone);
      }),
      ...(nextPageToken === undefined ? {} : { nextPageToken }),
      ...(nextSyncToken === undefined ? {} : { nextSyncToken }),
    };
  }
  async get(eventId: string): Promise<Item> {
    const response = await this.request(`${this.base}/${id(eventId)}`, 'GET');
    const result = classify(await this.json(response), this.options.timeZone);
    if (result.id !== eventId) throw new GoogleCalendarError('invalid_response');
    return result;
  }
  async insert(
    localId: string,
    event: ScheduleEventInput,
    requestedId = stableRemoteId(localId),
  ): Promise<Item> {
    const eventId = id(requestedId);
    const { location, ...fields } = toGoogle(event, this.options.timeZone);
    const body = {
      ...fields,
      ...(location === null ? {} : { location }),
      id: eventId,
      extendedProperties: { private: { workbenchId: localId } },
    };
    const response = await this.request(`${this.base}?sendUpdates=none`, 'POST', body);
    const result = classify(await this.json(response), this.options.timeZone);
    if (
      result.kind !== 'event' ||
      result.id !== eventId ||
      result.owner !== localId ||
      !sameOwned(result.event, validateEventInput(event))
    )
      throw new GoogleCalendarError('invalid_response');
    return result;
  }
  async confirmInsert(
    localId: string,
    event: ScheduleEventInput,
    requestedId = stableRemoteId(localId),
  ): Promise<Item> {
    const eventId = id(requestedId);
    toGoogle(event, this.options.timeZone);
    const result = await this.get(eventId);
    if (
      result.kind !== 'event' ||
      result.owner !== localId ||
      !sameOwned(result.event, validateEventInput(event))
    )
      throw new GoogleCalendarError('conflict');
    return result;
  }
  private async requireEditable(eventId: string, version: string): Promise<void> {
    const current = await this.get(eventId);
    if (current.kind !== 'event' || current.etag !== version)
      throw new GoogleCalendarError('conflict');
  }
  async patch(eventId: string, version: string, event: ScheduleEventInput): Promise<Item> {
    id(eventId);
    const validatedVersion = etag(version);
    const body = toGoogle(event, this.options.timeZone);
    await this.requireEditable(eventId, validatedVersion);
    const response = await this.request(
      `${this.base}/${eventId}?sendUpdates=none`,
      'PATCH',
      body,
      validatedVersion,
    );
    const result = classify(await this.json(response), this.options.timeZone);
    if (
      result.kind !== 'event' ||
      result.id !== eventId ||
      !sameOwned(result.event, validateEventInput(event))
    )
      throw new GoogleCalendarError('invalid_response');
    return result;
  }
  async delete(eventId: string, version: string): Promise<void> {
    id(eventId);
    const validatedVersion = etag(version);
    await this.requireEditable(eventId, validatedVersion);
    await this.request(
      `${this.base}/${eventId}?sendUpdates=none`,
      'DELETE',
      undefined,
      validatedVersion,
    );
  }
  private async json(response: Response): Promise<unknown> {
    try {
      return await response.json();
    } catch {
      throw new GoogleCalendarError('invalid_response');
    }
  }
  private async request(
    url: string,
    method: string,
    body?: unknown,
    version?: string,
    listing = false,
  ): Promise<Response> {
    let response: Response;
    try {
      const token = await this.options.accessToken();
      if (!/^[\x21-\x7e]+$/u.test(token)) throw new Error('invalid token');
      const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
      if (body !== undefined) headers['Content-Type'] = 'application/json';
      if (version !== undefined) headers['If-Match'] = version;
      response = await this.options.fetch(url, {
        method,
        headers,
        redirect: 'error',
        cache: 'no-store',
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    } catch {
      throw new GoogleCalendarError('network');
    }
    if (response.ok) return response;
    if (response.status === 410 && listing) throw new CursorExpiredError();
    if (response.status === 409 || response.status === 412)
      throw new GoogleCalendarError('conflict');
    if (response.status === 410) throw new GoogleCalendarError('gone');
    if (response.status === 404) throw new GoogleCalendarError('not_found');
    if (response.status === 401) throw new GoogleCalendarError('unauthorized');
    if (response.status >= 500 && response.status <= 599)
      throw new GoogleCalendarError('transient');
    let rateLimit = response.status === 429;
    if (response.status === 403) {
      try {
        const error = object(object(await response.json())?.error);
        rateLimit =
          Array.isArray(error?.errors) &&
          error.errors.some((entry: unknown) =>
            ['rateLimitExceeded', 'userRateLimitExceeded'].includes(String(object(entry)?.reason)),
          );
      } catch {
        /* Preserve generic error without exposing the body. */
      }
    }
    if (rateLimit) {
      const retryAfter = response.headers.get('retry-after');
      const seconds =
        retryAfter !== null && /^\d{1,4}$/u.test(retryAfter) && Number(retryAfter) <= 3600
          ? Number(retryAfter)
          : undefined;
      throw new GoogleCalendarError('rate_limit', seconds);
    }
    throw new GoogleCalendarError('remote');
  }
}
