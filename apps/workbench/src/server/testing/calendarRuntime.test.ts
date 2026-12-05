import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, it, vi } from 'vitest';
import { createApp } from '../app.js';
import { ServerFileStore } from '../adapters/fileStore.js';
import { ServerScheduleStore } from '../adapters/scheduleStore.js';
import { GOOGLE_CALENDAR_SCOPE } from '../adapters/googleCalendarHttp.js';
import { createCalendarTestRuntime } from './calendarRuntime.js';

const ID = '01ARZ3NDEKTSV4RRFFQ69G5FAV';
const evidence = {
  calendarId: 'dedicated-test',
  primary: false,
  role: 'owner',
  appCreated: true,
  scope: GOOGLE_CALENDAR_SCOPE,
};

it('NOR-258 AC-22: default server schedule stays offline', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'calendar-offline-'));
  const fetch = vi.spyOn(globalThis, 'fetch');
  try {
    const app = createApp(
      new ServerFileStore(root),
      undefined,
      { clock: () => new Date(), createId: () => ID },
      undefined,
      undefined,
      undefined,
      new ServerScheduleStore(root),
    );
    expect(
      (
        await app.request('/api/schedule/events', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ title: 'offline', date: '2026-12-01' }),
        })
      ).status,
    ).toBe(201);
    expect(fetch).not.toHaveBeenCalled();
  } finally {
    fetch.mockRestore();
    await rm(root, { recursive: true, force: true });
  }
});

it('NOR-258 AC-22: test runtime rejects mismatched or absent provider proof before migration or HTTP', async () => {
  for (const proof of [
    null,
    { ...evidence, calendarId: 'other' },
    { ...evidence, primary: true },
    { ...evidence, role: 'writer' },
    { ...evidence, appCreated: false },
    { ...evidence, scope: 'wider-scope' },
  ]) {
    const root = await mkdtemp(path.join(tmpdir(), 'calendar-denied-'));
    try {
      const fetch = vi.fn(async () => Response.json({}));
      await expect(
        createCalendarTestRuntime({
          root,
          calendarId: 'dedicated-test',
          verify: async () => proof,
          fetch,
          createId: () => ID,
        }),
      ).rejects.toThrow();
      await expect(readFile(path.join(root, 'schedule', 'state-v2.json'))).rejects.toThrow();
      expect(fetch).not.toHaveBeenCalled();
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }
});

it('NOR-258 AC-22: verified test runtime imports all-day data and stops after permission loss', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'calendar-runtime-'));
  try {
    const event = {
      id: 'direct-event',
      etag: '"v1"',
      summary: 'remote',
      start: { date: '2026-12-01' },
      end: { date: '2026-12-03' },
    };
    const fetch = vi.fn(async (address: string) =>
      new URL(address).pathname.endsWith('/direct-event')
        ? Response.json(event)
        : Response.json({ items: [event], nextSyncToken: 'cursor-1' }),
    );
    let allowed = true;
    const runtime = await createCalendarTestRuntime({
      root,
      calendarId: 'dedicated-test',
      verify: async () => (allowed ? evidence : null),
      fetch,
      createId: () => ID,
    });
    expect(fetch).not.toHaveBeenCalled();
    expect(await runtime.sync()).toBe('synced');
    expect(await (await runtime.app.request(`/api/schedule/events/${ID}`)).json()).toMatchObject({
      title: 'remote',
      date: '2026-12-01',
      endDate: '2026-12-02',
    });
    const before = await readFile(path.join(root, 'schedule', 'state-v2.json'), 'utf8');
    const calls = fetch.mock.calls.length;
    allowed = false;
    await expect(runtime.sync()).rejects.toThrow();
    expect(fetch.mock.calls.length).toBe(calls);
    expect(await readFile(path.join(root, 'schedule', 'state-v2.json'), 'utf8')).toBe(before);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
