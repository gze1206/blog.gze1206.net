import { describe, expect, it, vi } from 'vitest';
import { GoogleCalendarHttp, GoogleCalendarError } from './googleCalendarHttp.js';
import { CursorExpiredError } from '../../core/calendarSync/remote.js';

const localId = '01ARZ3NDEKTSV4RRFFQ69G5FAV';
const event = {
  title: 'meeting',
  date: '2026-12-01',
  time: '09:00',
  endTime: '10:00',
  location: 'room',
  notes: 'private',
  exceptions: [],
  completed: [],
};
const item = {
  id: 'remote1',
  etag: '"v1"',
  status: 'confirmed',
  summary: 'meeting',
  location: 'room',
  description: 'private',
  start: { dateTime: '2026-12-01T00:00:00Z' },
  end: { dateTime: '2026-12-01T01:00:00Z' },
};
function setup(responses: Response[]) {
  const fetch = vi.fn(async (_url: string, _init?: RequestInit) => {
    const response = responses.shift();
    if (!response) throw new Error('unexpected network');
    return response;
  });
  const adapter = new GoogleCalendarHttp({
    calendarId: 'dedicated@group.calendar.google.com',
    accessToken: async () => 'fake-secret-token',
    fetch,
    timeZone: 'Asia/Seoul',
  });
  return { adapter, fetch };
}
function callAt(fetch: ReturnType<typeof setup>['fetch'], index: number) {
  const call = fetch.mock.calls[index];
  if (!call) throw new Error('missing request');
  return call;
}
const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers });

it('classifies rejection predicates with fixed reasons', async () => {
  const variants = [
    [{ ...item, recurrence: ['RRULE:FREQ=DAILY'] }, 'RECURRENCE'],
    [{ ...item, status: 'tentative' }, 'STATUS'],
    [{ ...item, transparency: 'transparent' }, 'SEMANTICS'],
    [{ ...item, eventType: 'focusTime' }, 'EVENT_TYPE'],
    [{ ...item, etag: 'invalid' }, 'VERSION'],
    [
      { ...item, start: { dateTime: '2026-12-01T00:00:00Z', timeZone: 'Invalid/Zone' } },
      'TIME_ZONE',
    ],
    [{ ...item, start: { dateTime: '2026-12-01T00:00:00Z', extra: true } }, 'ENDPOINT'],
    [{ ...item, start: { dateTime: '2026-12-01T00:00:01Z' } }, 'TIME_VALUE'],
    [{ ...item, summary: undefined }, 'PROJECTION'],
    [{ ...item, summary: ' meeting ' }, 'TEXT_NORMALIZATION'],
    [{ ...item, start: { date: '2026-12-01' } }, 'TIME_FORM'],
    [{ ...item, start: { date: '2026-12-01' }, end: { date: '2026-12-01' } }, 'DATE_RANGE'],
    [{ ...item, summary: '' }, 'DOMAIN_VALIDATION'],
  ] as const;
  const test = setup([json({ items: variants.map(([value]) => value), nextSyncToken: 'cursor' })]);
  expect(
    (await test.adapter.list(null, null)).items.map(
      (entry) => entry.kind === 'unsupported' && entry.reason,
    ),
  ).toEqual(variants.map(([, reason]) => reason));
});

describe('NOR-258 Google Calendar HTTP adapter', () => {
  it('preserves date-only bounds across valid zones while rejecting invalid ranges and shapes', async () => {
    const bounds = (startZone: string, endZone: string) => ({
      ...item,
      start: { date: '2026-12-01', timeZone: startZone },
      end: { date: '2026-12-03', timeZone: endZone },
    });
    const values = [
      bounds('Asia/Seoul', 'America/Los_Angeles'),
      bounds('Europe/London', 'Asia/Tokyo'),
      bounds('Invalid/Zone', 'Asia/Tokyo'),
      {
        ...bounds('Asia/Seoul', 'Asia/Tokyo'),
        end: { date: '2026-12-01', timeZone: 'Asia/Tokyo' },
      },
      {
        ...bounds('Asia/Seoul', 'Asia/Tokyo'),
        end: { dateTime: '2026-12-03T00:00:00Z', timeZone: 'UTC' },
      },
      {
        ...bounds('Asia/Seoul', 'Asia/Tokyo'),
        start: { date: '2026-12-01', dateTime: '2026-12-01T00:00:00Z', timeZone: 'Asia/Seoul' },
      },
    ];
    const adapter = new GoogleCalendarHttp({
      calendarId: 'dedicated-test',
      accessToken: async () => 'fixture',
      timeZone: 'UTC',
      fetch: async () => json({ items: values, nextSyncToken: 'cursor' }),
    });
    const result = (await adapter.list(null, null)).items;
    for (const event of result.slice(0, 2))
      expect(event).toMatchObject({
        kind: 'event',
        event: { date: '2026-12-01', endDate: '2026-12-02' },
      });
    expect(result.slice(2).map((entry) => entry.kind)).toEqual([
      'unsupported',
      'unsupported',
      'unsupported',
      'unsupported',
    ]);
  });
  it('preserves timed instants and all-day dates with documented zone forms', async () => {
    const adapter = new GoogleCalendarHttp({
      calendarId: 'dedicated-test',
      accessToken: async () => 'fixture',
      timeZone: 'UTC',
      fetch: async () =>
        json({
          items: [
            {
              ...item,
              start: { dateTime: '2026-12-03T19:00:00+09:00', timeZone: 'Asia/Seoul' },
              end: { dateTime: '2026-12-03T20:00:00+09:00', timeZone: 'Asia/Seoul' },
            },
            {
              ...item,
              start: { date: '2026-12-01', timeZone: 'Etc/UTC' },
              end: { date: '2026-12-03', timeZone: 'Etc/UTC' },
            },
            { ...item, start: { dateTime: '2026-12-03T10:00:00', timeZone: 'Asia/Seoul' } },
            { ...item, start: { dateTime: '2026-12-03T10:00:00Z', timeZone: 'Invalid/Zone' } },
          ],
          nextSyncToken: 'cursor',
        }),
    });
    const values = (await adapter.list(null, null)).items;
    expect(values[0]).toMatchObject({
      kind: 'event',
      event: { date: '2026-12-03', time: '10:00', endTime: '11:00' },
    });
    expect(values[1]).toMatchObject({
      kind: 'event',
      event: { date: '2026-12-01', endDate: '2026-12-02' },
    });
    expect(values.slice(2).map((value) => value.kind)).toEqual(['unsupported', 'unsupported']);
  });
  it('NOR-258 AC-13: rejects unsafe calendar identities and never follows redirects', async () => {
    const fetch = vi.fn();
    for (const calendarId of ['primary', '../evil', '', 'x/y'])
      expect(
        () =>
          new GoogleCalendarHttp({
            calendarId,
            accessToken: async () => 'token',
            fetch,
            timeZone: 'UTC',
          }),
      ).toThrow();
    const test = setup([json({ items: [], nextSyncToken: 'sync' })]);
    await test.adapter.list(null, null);
    const [url, init] = callAt(test.fetch, 0);
    expect(new URL(url).origin).toBe('https://www.googleapis.com');
    expect(new URL(url).pathname).toBe(
      '/calendar/v3/calendars/dedicated%40group.calendar.google.com/events',
    );
    expect(init?.redirect).toBe('error');
    expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer fake-secret-token');
  });
  it('NOR-258 AC-14: pages keep sync token, cancelled and recurring events are not assumed deletions', async () => {
    const test = setup([
      json({
        items: [
          item,
          { id: 'dead', status: 'cancelled' },
          { id: 'instance', status: 'cancelled', recurringEventId: 'series' },
        ],
        nextPageToken: 'page',
      }),
      json({ items: [], nextSyncToken: 'new' }),
      new Response(null, { status: 410 }),
    ]);
    const first = await test.adapter.list('old', null);
    expect(first.items.map((entry) => entry.kind)).toEqual(['event', 'cancelled', 'unsupported']);
    expect(first.nextPageToken).toBe('page');
    expect(first.items[1]).toMatchObject({ kind: 'cancelled', id: 'dead', recurring: 'unknown' });
    expect((await test.adapter.list('old', 'page')).nextSyncToken).toBe('new');
    const url = new URL(callAt(test.fetch, 1)[0]);
    expect(url.searchParams.get('syncToken')).toBe('old');
    expect(url.searchParams.get('pageToken')).toBe('page');
    expect(url.searchParams.get('showDeleted')).toBe('true');
    await expect(test.adapter.list('old', null)).rejects.toBeInstanceOf(CursorExpiredError);
  });
  it('NOR-258 AC-15: insert uses deterministic id and marker and never blindly retries', async () => {
    const test = setup([json(item, 409)]);
    await expect(test.adapter.insert(localId, event)).rejects.toMatchObject({ kind: 'conflict' });
    expect(test.fetch).toHaveBeenCalledTimes(1);
    const body = JSON.parse(String(callAt(test.fetch, 0)[1]?.body));
    expect(body.id).toMatch(/^[0-9a-v]{5,1024}$/);
    expect(body.extendedProperties.private.workbenchId).toBe(localId);
    expect(body.start).toEqual({ dateTime: '2026-12-01T00:00:00.000Z', timeZone: 'Asia/Seoul' });
  });
  it('NOR-258 AC-15: create omits an absent location', async () => {
    const test = setup([json({}, 409)]);
    const { location: _location, ...withoutLocation } = event;
    await expect(test.adapter.insert(localId, withoutLocation)).rejects.toMatchObject({
      kind: 'conflict',
    });
    const body = JSON.parse(String(callAt(test.fetch, 0)[1]?.body));
    expect(body).not.toHaveProperty('location');
  });
  it('NOR-258 AC-15: successful create confirms the returned marker, id and contents', async () => {
    const eventId = '303141525a334e44454b54535634525246465136394735464156';
    const wrong = {
      ...item,
      id: eventId,
      summary: 'changed elsewhere',
      extendedProperties: { private: { workbenchId: localId } },
    };
    const test = setup([json(wrong)]);
    await expect(test.adapter.insert(localId, event)).rejects.toMatchObject({
      kind: 'invalid_response',
    });
  });
  it('NOR-258 AC-15: uncertain insert is confirmed only for matching id, marker and owned content', async () => {
    const eventId = '303141525a334e44454b54535634525246465136394735464156';
    const remote = {
      ...item,
      id: eventId,
      extendedProperties: { private: { workbenchId: localId } },
    };
    const test = setup([
      json(remote),
      json({ ...remote, summary: 'different' }),
      json({ ...remote, extendedProperties: { private: { workbenchId: 'other' } } }),
    ]);
    await expect(test.adapter.confirmInsert(localId, event)).resolves.toMatchObject({
      kind: 'event',
      id: eventId,
    });
    await expect(test.adapter.confirmInsert(localId, event)).rejects.toMatchObject({
      kind: 'conflict',
    });
    await expect(test.adapter.confirmInsert(localId, event)).rejects.toMatchObject({
      kind: 'conflict',
    });
    expect(test.fetch.mock.calls.map((call) => call[1]?.method)).toEqual(['GET', 'GET', 'GET']);
  });
  it('NOR-258 AC-14: full-list 410 is not an expired cursor', async () => {
    const test = setup([new Response(null, { status: 410 })]);
    await expect(test.adapter.list(null, null)).rejects.toMatchObject({ kind: 'gone' });
  });
  it('NOR-258 AC-18: server errors are retryable without automatic write replay', async () => {
    const test = setup([new Response(null, { status: 503 })]);
    await expect(test.adapter.insert(localId, event)).rejects.toMatchObject({ kind: 'transient' });
    expect(test.fetch).toHaveBeenCalledTimes(1);
  });
  it('NOR-258 AC-16: patch and delete require etags and keep 412/410 distinct', async () => {
    const test = setup([
      json(item),
      json({ error: { message: 'private' } }, 412),
      json(item),
      new Response(null, { status: 410 }),
    ]);
    await expect(test.adapter.patch('remote1', '', event)).rejects.toThrow();
    expect(test.fetch).not.toHaveBeenCalled();
    await expect(test.adapter.patch('remote1', '"v1"', event)).rejects.toMatchObject({
      kind: 'conflict',
    });
    expect(new Headers(callAt(test.fetch, 1)[1]?.headers).get('If-Match')).toBe('"v1"');
    await expect(test.adapter.delete('remote1', '"v1"')).rejects.toMatchObject({ kind: 'gone' });
    expect(callAt(test.fetch, 3)[1]?.method).toBe('DELETE');
    expect(new Headers(callAt(test.fetch, 3)[1]?.headers).get('If-Match')).toBe('"v1"');
  });
  it('NOR-258 AC-16: never mutates a remote recurring event', async () => {
    const recurring = { ...item, recurrence: ['RRULE:FREQ=DAILY'] };
    const test = setup([json(recurring), json(recurring)]);
    await expect(test.adapter.patch('remote1', '"v1"', event)).rejects.toMatchObject({
      kind: 'conflict',
    });
    await expect(test.adapter.delete('remote1', '"v1"')).rejects.toMatchObject({
      kind: 'conflict',
    });
    expect(test.fetch.mock.calls.map((call) => call[1]?.method)).toEqual(['GET', 'GET']);
  });
  it('NOR-258 AC-16: preflight and conditional writes succeed for a single event', async () => {
    const test = setup([json(item), json(item), json(item), new Response(null, { status: 204 })]);
    await expect(test.adapter.patch('remote1', '"v1"', event)).resolves.toMatchObject({
      kind: 'event',
      id: 'remote1',
    });
    await expect(test.adapter.delete('remote1', '"v1"')).resolves.toBeUndefined();
    expect(test.fetch.mock.calls.map((call) => call[1]?.method)).toEqual([
      'GET',
      'PATCH',
      'GET',
      'DELETE',
    ]);
  });
  it('NOR-258 AC-16: rejects stale etag during preflight', async () => {
    const test = setup([json({ ...item, etag: '"v2"' })]);
    await expect(test.adapter.delete('remote1', '"v1"')).rejects.toMatchObject({
      kind: 'conflict',
    });
    expect(test.fetch).toHaveBeenCalledTimes(1);
  });
  it('NOR-258 AC-17: converts all-day exclusive end and quarantines unsupported remote details', async () => {
    const test = setup([
      json({
        items: [
          {
            id: 'all',
            etag: '"a"',
            summary: 'trip',
            start: { date: '2024-02-28' },
            end: { date: '2024-03-01' },
          },
          { ...item, attendees: [{ email: 'hidden' }] },
        ],
        nextSyncToken: 'done',
      }),
    ]);
    const result = await test.adapter.list(null, null);
    expect(result.items[0]).toMatchObject({
      kind: 'event',
      event: { date: '2024-02-28', endDate: '2024-02-29' },
    });
    expect(result.items[1]).toMatchObject({ kind: 'unsupported' });
  });
  it('NOR-258 AC-17: unsupported tentative status is never flattened to a normal event', async () => {
    const test = setup([
      json({ items: [{ ...item, status: 'tentative' }], nextSyncToken: 'done' }),
    ]);
    expect((await test.adapter.list(null, null)).items[0]).toMatchObject({ kind: 'unsupported' });
  });
  it('NOR-258 AC-17: handles explicit offsets with valid time zones', async () => {
    const endpoints = {
      start: { dateTime: '2026-12-01T09:00:00+09:00', timeZone: 'Asia/Seoul' },
      end: { dateTime: '2026-12-01T10:00:00+09:00', timeZone: 'Asia/Seoul' },
    };
    const test = setup([
      json({
        items: [
          { ...item, ...endpoints },
          { ...item, start: { ...endpoints.start, timeZone: 'UTC' }, end: endpoints.end },
        ],
        nextSyncToken: 'done',
      }),
    ]);
    const result = await test.adapter.list(null, null);
    expect(result.items.map((entry) => entry.kind)).toEqual(['event', 'event']);
  });
  it('NOR-258 AC-15: successful create checks its marker and owned fields', async () => {
    const eventId = '303141525a334e44454b54535634525246465136394735464156';
    const test = setup([
      json({ ...item, id: eventId, extendedProperties: { private: { workbenchId: localId } } }),
    ]);
    await expect(test.adapter.insert(localId, event)).resolves.toMatchObject({
      kind: 'event',
      id: eventId,
      owner: localId,
    });
  });
  it('NOR-258 AC-17: rejects lossy outbound text and unsupported ancient dates before network', async () => {
    const test = setup([]);
    await expect(test.adapter.insert(localId, { ...event, title: ' meeting ' })).rejects.toThrow();
    await expect(test.adapter.insert(localId, { ...event, date: '0099-01-01' })).rejects.toThrow();
    expect(test.fetch).not.toHaveBeenCalled();
  });
  it('NOR-258 AC-18: 429 is not retried and no token or payload is logged', async () => {
    const logger = vi.spyOn(console, 'error').mockImplementation(() => {});
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    try {
      const test = setup([new Response(null, { status: 429, headers: { 'Retry-After': '3' } })]);
      await expect(test.adapter.list(null, null)).rejects.toMatchObject({
        kind: 'rate_limit',
        retryAfterSeconds: 3,
      });
      expect(test.fetch).toHaveBeenCalledTimes(1);
      expect(logger).not.toHaveBeenCalled();
      expect(log).not.toHaveBeenCalled();
    } finally {
      logger.mockRestore();
      log.mockRestore();
    }
  });
  it('NOR-258 AC-18: redacts remote and network errors and classifies rate limits', async () => {
    const test = setup([
      json(
        { error: { message: 'secret response', errors: [{ reason: 'rateLimitExceeded' }] } },
        403,
        { 'Retry-After': '12' },
      ),
    ]);
    const error = await test.adapter.list(null, null).catch((value: unknown) => value);
    expect(error).toBeInstanceOf(GoogleCalendarError);
    expect(error).toMatchObject({ kind: 'rate_limit', retryAfterSeconds: 12 });
    expect(String(error)).not.toContain('secret response');
    expect(String(error)).not.toContain('fake-secret-token');
    const failing = new GoogleCalendarHttp({
      calendarId: 'dedicated@group.calendar.google.com',
      accessToken: async () => 'fake-secret-token',
      fetch: async () => {
        throw new Error('private fake-secret-token');
      },
      timeZone: 'UTC',
    });
    await expect(failing.list(null, null)).rejects.toThrow('network');
    await expect(failing.list(null, null)).rejects.not.toThrow('fake-secret-token');
  });
});
