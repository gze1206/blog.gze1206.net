import { EventEmitter } from 'node:events';
import { Readable } from 'node:stream';
import { beforeEach, describe, expect, it, vi } from 'vitest';
const fake = vi.hoisted(() => ({
  request: vi.fn(),
  destroy: vi.fn(),
  status: 200,
  data: '{}',
  hang: false,
}));
vi.mock('node:https', () => ({ default: { request: fake.request } }));
import { createReadOnlyGoogleFetch } from './calendarReadOnlyFetch.js';
beforeEach(() => {
  fake.request.mockReset();
  fake.destroy.mockReset();
  fake.status = 200;
  fake.data = '{}';
  fake.hang = false;
  fake.request.mockImplementation((_url, _options, callback) => {
    const req = new EventEmitter() as EventEmitter & { end: () => void; destroy: () => void };
    req.destroy = fake.destroy;
    req.end = () => {
      if (fake.hang) return;
      const res = Readable.from([Buffer.from(fake.data)]) as Readable & { statusCode: number };
      res.statusCode = fake.status;
      queueMicrotask(() => callback(res));
    };
    return req;
  });
});
describe('NOR-258 AC-42 pinned read-only transport', () => {
  it('permits only the bound calendar GET and enables normal TLS verification', async () => {
    const fetch = createReadOnlyGoogleFetch('fixture@group.calendar.google.com');
    await expect(
      fetch(
        'https://www.googleapis.com/calendar/v3/calendars/fixture%40group.calendar.google.com/events?showDeleted=true',
        { method: 'GET', redirect: 'error', headers: { authorization: 'Bearer fixture' } },
      ),
    ).resolves.toMatchObject({ ok: true });
    expect(fake.request.mock.calls[0]?.[1]).toMatchObject({
      rejectUnauthorized: true,
      method: 'GET',
    });
    await expect(
      fetch('https://www.googleapis.com/calendar/v3/calendars/other/events', { redirect: 'error' }),
    ).rejects.toThrow();
    await expect(
      fetch(
        'https://www.googleapis.com/calendar/v3/calendars/fixture%40group.calendar.google.com/events',
        { method: 'DELETE', redirect: 'error' },
      ),
    ).rejects.toThrow();
    expect(fake.request).toHaveBeenCalledTimes(1);
  });
  it.each([
    [302, '{}'],
    [200, 'x'.repeat(131073)],
  ] as const)('rejects redirects and oversized responses', async (status, data) => {
    fake.status = status;
    fake.data = data;
    const fetch = createReadOnlyGoogleFetch('fixture');
    await expect(
      fetch('https://www.googleapis.com/oauth2/v3/certs', { redirect: 'error' }),
    ).rejects.toThrow();
  });
  it('aborts a stalled request after its deadline', async () => {
    vi.useFakeTimers();
    fake.hang = true;
    try {
      const fetch = createReadOnlyGoogleFetch('fixture');
      const pending = fetch('https://www.googleapis.com/oauth2/v3/certs', { redirect: 'error' });
      const checked = expect(pending).rejects.toThrow();
      await vi.advanceTimersByTimeAsync(120000);
      await checked;
    } finally {
      vi.useRealTimers();
    }
  });
  it('NOR-258 AC-43 propagates cancellation to the underlying request', async () => {
    fake.hang = true;
    const controller = new AbortController();
    const fetch = createReadOnlyGoogleFetch('fixture');
    const pending = fetch('https://www.googleapis.com/calendar/v3/calendars/fixture/events', {
      redirect: 'error',
      signal: controller.signal,
      headers: { authorization: 'Bearer fixture' },
    });
    const checked = expect(pending).rejects.toThrow();
    controller.abort();
    await checked;
    expect(fake.destroy).toHaveBeenCalledOnce();
  });
});
