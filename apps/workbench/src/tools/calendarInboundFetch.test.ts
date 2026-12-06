import { EventEmitter } from 'node:events';
import { Readable } from 'node:stream';
import { beforeEach, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => ({ request: vi.fn(), status: 200, body: '{}' }));
vi.mock('node:https', () => ({ default: { request: fake.request } }));
import { createInboundGoogleFetch } from './calendarInboundFetch.js';

beforeEach(() => {
  fake.request.mockReset();
  fake.status = 200;
  fake.body = '{}';
  fake.request.mockImplementation((_url, _options, callback) => {
    const req = new EventEmitter() as EventEmitter & { end: () => void; destroy: () => void };
    req.destroy = () => {};
    req.end = () => {
      const res = Readable.from([Buffer.from(fake.body)]) as Readable & { statusCode: number };
      res.statusCode = fake.status;
      queueMicrotask(() => callback(res));
    };
    return req;
  });
});
const base = 'https://www.googleapis.com/calendar/v3/calendars/fixture/events';
const init = {
  method: 'GET',
  redirect: 'error' as const,
  headers: { authorization: 'Bearer fixture' },
};

it('preserves incremental 410 and tracked event 404 for the inbound adapter', async () => {
  const fetch = createInboundGoogleFetch('fixture', () => new Set(['abc123']));
  fake.status = 410;
  expect((await fetch(`${base}?syncToken=expired`, init)).status).toBe(410);
  fake.status = 404;
  expect((await fetch(`${base}/abc123`, init)).status).toBe(404);
});

it('rejects untracked and cross-calendar GETs before network and excludes unrelated list items', async () => {
  const fetch = createInboundGoogleFetch('fixture', () => new Set(['abc123']));
  await expect(fetch(`${base}/other`, init)).rejects.toThrow();
  await expect(
    fetch('https://www.googleapis.com/calendar/v3/calendars/other/events/abc123', init),
  ).rejects.toThrow();
  expect(fake.request).not.toHaveBeenCalled();
  fake.body = JSON.stringify({
    items: [{ id: 'other', summary: 'private' }],
    nextSyncToken: 'cursor',
  });
  expect(await (await fetch(base, init)).json()).toEqual({ items: [], nextSyncToken: 'cursor' });
});

it('returns tracked list and event responses and rejects authorization failures', async () => {
  const fetch = createInboundGoogleFetch('fixture', () => new Set(['abc123']));
  fake.body = JSON.stringify({ items: [{ id: 'abc123' }], nextSyncToken: 'next' });
  expect(await (await fetch(base, init)).json()).toMatchObject({ nextSyncToken: 'next' });
  fake.body = JSON.stringify({ id: 'abc123' });
  expect(await (await fetch(`${base}/abc123`, init)).json()).toEqual({ id: 'abc123' });
  for (const status of [401, 403]) {
    fake.status = status;
    await expect(fetch(base, init)).rejects.toThrow('inbound request failed');
  }
});

it('rejects oversized responses without exposing their contents', async () => {
  const fetch = createInboundGoogleFetch('fixture', () => new Set(['abc123']));
  fake.body = 'x'.repeat(131073);
  await expect(fetch(base, init)).rejects.toThrow('inbound request failed');
});

it('rejects structurally invalid list rows', async () => {
  const fetch = createInboundGoogleFetch('fixture', () => new Set(['abc123']));
  for (const item of [null, {}, { id: 42 }, []]) {
    fake.body = JSON.stringify({ items: [item], nextSyncToken: 'next' });
    await expect(fetch(base, init)).rejects.toThrow('inbound request failed');
  }
});

it('reports fixed list rejection reasons without response data', async () => {
  const reasons: string[] = [];
  const guarded = createInboundGoogleFetch(
    'fixture',
    () => new Set(),
    (reason, status) => reasons.push(`${reason}${status === undefined ? '' : `_${status}`}`),
  );
  fake.status = 410;
  expect((await guarded(base, init)).status).toBe(410);
  expect(reasons.pop()).toBe('LIST_HTTP_STATUS_410');
  fake.status = 403;
  await expect(guarded(base, init)).rejects.toThrow();
  expect(reasons.pop()).toBe('LIST_HTTP_STATUS_403');
  fake.status = 200;
  fake.body = JSON.stringify({ items: 'private' });
  await expect(guarded(base, init)).rejects.toThrow();
  expect(reasons.pop()).toBe('LIST_ENVELOPE');
  await expect(guarded(`${base}?private=secret`, init)).rejects.toThrow();
  expect(reasons.pop()).toBe('LIST_QUERY_REJECTED');
});

it('distinguishes malformed response, row identity, and pagination without data', async () => {
  const reasons: string[] = [];
  const guarded = createInboundGoogleFetch(
    'fixture',
    () => new Set(['abc123']),
    (reason) => reasons.push(reason),
  );
  for (const [body, path, reason] of [
    ['not json', base, 'LIST_JSON'],
    [JSON.stringify({ items: [null], nextSyncToken: 'x' }), base, 'LIST_ITEM_IDENTITY'],
    [JSON.stringify({ items: [], nextSyncToken: '' }), base, 'LIST_PAGINATION'],
    [JSON.stringify({ id: 'different' }), `${base}/abc123`, 'GET_IDENTITY'],
    ['[]', `${base}/abc123`, 'GET_ENVELOPE'],
  ] as const) {
    fake.body = body;
    await expect(guarded(path, init)).rejects.toThrow();
    expect(reasons.pop()).toBe(reason);
  }
});
