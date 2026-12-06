import { expect, it, vi } from 'vitest';
import { verifyProductionCalendar } from './googleCalendarOwnership.js';

const calendarId = 'fixture@group.calendar.google.com';
it('GH-208 AC-2 verifies the recorded non-primary calendar and owner role', async () => {
  const fetch = vi.fn(async (_url: string, _init?: RequestInit) =>
    Response.json({ id: calendarId, accessRole: 'owner' }),
  );
  await expect(
    verifyProductionCalendar(calendarId, 'synthetic-access', { fetch }),
  ).resolves.toBeUndefined();
  expect(fetch).toHaveBeenCalledOnce();
  expect(fetch.mock.calls[0]?.[0]).toBe(
    'https://www.googleapis.com/calendar/v3/users/me/calendarList/fixture%40group.calendar.google.com',
  );
});
it.each([
  { id: calendarId, accessRole: 'writer' },
  { id: calendarId, accessRole: 'owner', primary: true },
  { id: calendarId, accessRole: 'owner', deleted: true },
  { id: 'different', accessRole: 'owner' },
])('GH-208 AC-2 rejects unexpected calendar metadata', async (metadata) => {
  const fetch = vi.fn(async (_url: string, _init?: RequestInit) => Response.json(metadata));
  await expect(verifyProductionCalendar(calendarId, 'synthetic-access', { fetch })).rejects.toThrow(
    'Google calendar verification failed',
  );
});
