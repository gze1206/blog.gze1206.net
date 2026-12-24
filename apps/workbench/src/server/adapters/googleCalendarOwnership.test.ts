import { expect, it, vi } from 'vitest';
import { verifyProductionCalendar } from './googleCalendarOwnership.js';

const calendarId = 'fixture@group.calendar.google.com';
it('GH-208 AC-2 GH-258 AC-1 verifies recorded calendar metadata with the narrow scope endpoint', async () => {
  const fetch = vi.fn(async (_url: string, _init?: RequestInit) =>
    Response.json({ id: calendarId }),
  );
  await expect(
    verifyProductionCalendar(calendarId, 'synthetic-access', { fetch }),
  ).resolves.toBeUndefined();
  expect(fetch.mock.calls[0]?.[0]).toBe(
    'https://www.googleapis.com/calendar/v3/calendars/fixture%40group.calendar.google.com',
  );
});
it.each([
  Response.json({ id: 'different' }),
  new Response('bad json'),
  new Response('x'.repeat(65537)),
  new Response('', { status: 403 }),
])('GH-258 AC-2 rejects invalid calendar metadata', async (response) => {
  await expect(
    verifyProductionCalendar(calendarId, 'synthetic-access', { fetch: async () => response }),
  ).rejects.toThrow('Google calendar verification failed');
});
it.each(['primary', '../bad'])(
  'GH-258 AC-3 rejects invalid ID before network access',
  async (id) => {
    const fetch = vi.fn();
    await expect(verifyProductionCalendar(id, 'synthetic-access', { fetch })).rejects.toThrow();
    expect(fetch).not.toHaveBeenCalled();
  },
);
