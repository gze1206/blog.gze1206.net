import { expect, it, vi } from 'vitest';
import { createProductionCalendarFetch } from './googleProductionFetch.js';

const id = 'fixture@group.calendar.google.com';
const base =
  'https://www.googleapis.com/calendar/v3/calendars/fixture%40group.calendar.google.com/events';
const headers = { authorization: 'Bearer synthetic-access' };
it('GH-208 AC-2 confines requests to the recorded calendar and rejects redirects', async () => {
  const transport = vi.fn(async (_url: string, _init?: RequestInit) =>
    Response.json({ items: [] }),
  );
  const fetch = createProductionCalendarFetch(id, transport);
  expect(
    (await fetch(`${base}?showDeleted=true&singleEvents=false`, { method: 'GET', headers })).status,
  ).toBe(200);
  expect(transport.mock.calls[0]?.[1]?.redirect).toBe('error');
  await expect(
    fetch(base.replace('fixture%40', 'other%40'), { method: 'GET', headers }),
  ).rejects.toThrow();
  await expect(
    fetch('https://example.invalid/events', { method: 'GET', headers }),
  ).rejects.toThrow();
  expect(transport).toHaveBeenCalledOnce();
});
it('GH-208 AC-4 requires conditional versions for event mutation', async () => {
  const transport = vi.fn(
    async (_url: string, _init?: RequestInit) => new Response(null, { status: 204 }),
  );
  const fetch = createProductionCalendarFetch(id, transport);
  await expect(
    fetch(`${base}/abc?sendUpdates=none`, { method: 'DELETE', headers }),
  ).rejects.toThrow();
  expect(
    (
      await fetch(`${base}/abc?sendUpdates=none`, {
        method: 'DELETE',
        headers: { ...headers, 'if-match': '"v1"' },
      })
    ).status,
  ).toBe(204);
  expect(transport).toHaveBeenCalledOnce();
});
it('GH-208 AC-2 rejects an oversized response', async () => {
  const transport = vi.fn(
    async (_url: string, _init?: RequestInit) => new Response('x'.repeat(1_048_577)),
  );
  const fetch = createProductionCalendarFetch(id, transport);
  await expect(
    fetch(`${base}?showDeleted=true&singleEvents=false`, { method: 'GET', headers }),
  ).rejects.toThrow();
});
