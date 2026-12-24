import { describe, expect, it, vi } from 'vitest';
import { createCalendarInsertFetch } from './calendarInsertFetch.js';

const url =
  'https://www.googleapis.com/calendar/v3/calendars/fixture%40group.calendar.google.com/events';
const init = {
  method: 'POST',
  redirect: 'error' as const,
  headers: { authorization: 'Bearer fixture' },
  body: JSON.stringify({ id: '0123456789abcdef0123456789abcdef' }),
};

describe('receipt-bound insert transport', () => {
  it('sends only the fixed insert and discards the response', async () => {
    const fetch = vi.fn(async () =>
      Response.json({ id: '0123456789abcdef0123456789abcdef', etag: '"v1"', secret: 'discarded' }),
    );
    const transport = createCalendarInsertFetch('fixture@group.calendar.google.com', fetch);
    const result = await transport(url, init);
    expect(await result.text()).toBe('');
    expect(fetch).toHaveBeenCalledOnce();
    expect(fetch).toHaveBeenCalledWith(
      url,
      expect.objectContaining({
        method: 'POST',
        redirect: 'error',
        headers: expect.objectContaining({ authorization: 'Bearer fixture' }),
      }),
    );
  });
  it('does not retry an ambiguous patch', async () => {
    const id = '0123456789abcdef0123456789abcdef';
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ id, etag: '"v1"' }))
      .mockRejectedValueOnce(new Error('lost'));
    const transport = createCalendarInsertFetch('fixture@group.calendar.google.com', fetch);
    await transport(url, init);
    const patch = { ...init, method: 'PATCH', body: JSON.stringify({ summary: 'changed' }) };
    await expect(transport(`${url}/${id}`, patch)).rejects.toThrow();
    await expect(transport(`${url}/${id}`, patch)).rejects.toThrow();
    await expect(
      transport(`${url}/${id}`, { method: 'DELETE', redirect: 'error', headers: init.headers }),
    ).rejects.toThrow();
    expect(fetch).toHaveBeenCalledTimes(2);
  });
  it.each([
    ['wrong calendar', url.replace('fixture', 'other'), init],
    ['wrong host', url.replace('www.googleapis.com', 'example.test'), init],
    ['wrong method', url, { ...init, method: 'DELETE' }],
    ['invalid id', url, { ...init, body: JSON.stringify({ id: 'unrelated' }) }],
  ])('rejects %s before transport', async (_name, target, options) => {
    const fetch = vi.fn();
    const transport = createCalendarInsertFetch('fixture@group.calendar.google.com', fetch);
    await expect(transport(target, options)).rejects.toThrow('insert request failed');
    expect(fetch).not.toHaveBeenCalled();
  });
});

it('persists a reservation after a lost response and refuses unrelated cleanup', async () => {
  const { mkdtemp, rm, readdir } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { createEventLedger, readEventLedger } = await import('./calendarEventLedger.js');
  const root = await mkdtemp(join(tmpdir(), 'event-ledger-'));
  try {
    const ledger = await createEventLedger(root);
    const fetch = vi.fn().mockRejectedValue(new Error('lost response'));
    const transport = createCalendarInsertFetch('fixture@group.calendar.google.com', fetch, ledger);
    await expect(transport(url, init)).rejects.toThrow();
    const entries = await readEventLedger(root, ledger.run);
    expect(entries).toEqual([{ id: '0123456789abcdef0123456789abcdef', status: 'reserved' }]);
    const reopened = createCalendarInsertFetch('fixture@group.calendar.google.com', fetch);
    await expect(
      reopened(`${url}/0123456789abcdef0123456789abcdef`, {
        method: 'DELETE',
        redirect: 'error',
        headers: init.headers,
      }),
    ).rejects.toThrow();
    expect(fetch).toHaveBeenCalledOnce();
    expect(await readdir(root)).toHaveLength(1);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
