import { expect, it, vi } from 'vitest';
import { createCalendarConflictRoutes } from './calendarConflictRoutes.js';

it('GH-208 AC-5 lists conflicts and only accepts explicit resolution choices', async () => {
  const list = vi.fn().mockResolvedValue([{ id: 'conflict', local: null, remote: null }]);
  const resolve = vi.fn().mockResolvedValue('resolved');
  const id = 'a'.repeat(64);
  const routes = createCalendarConflictRoutes({ list, resolve });
  expect((await routes.request('/api/calendar/conflicts')).status).toBe(200);
  expect(
    (
      await routes.request('/api/calendar/conflicts/' + id, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: 'http://localhost' },
        body: JSON.stringify({ choice: 'invalid' }),
      })
    ).status,
  ).toBe(400);
  expect(
    (
      await routes.request('/api/calendar/conflicts/' + id, {
        method: 'POST',
        headers: { 'content-type': 'text/plain', origin: 'https://evil.example' },
        body: JSON.stringify({ choice: 'local' }),
      })
    ).status,
  ).toBe(403);
  expect(
    (
      await routes.request('/api/calendar/conflicts/' + id, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: 'https://evil.example' },
        body: JSON.stringify({ choice: 'local' }),
      })
    ).status,
  ).toBe(403);
  expect(
    (
      await routes.request('/api/calendar/conflicts', {
        headers: { 'sec-fetch-site': 'cross-site' },
      })
    ).status,
  ).toBe(403);
  expect(resolve).not.toHaveBeenCalled();
  expect(
    (
      await routes.request('/api/calendar/conflicts/' + id, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: 'http://localhost' },
        body: JSON.stringify({ choice: 'local' }),
      })
    ).status,
  ).toBe(200);
  expect(resolve).toHaveBeenCalledWith(id, 'local');
});
