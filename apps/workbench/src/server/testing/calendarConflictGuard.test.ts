import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { GOOGLE_CALENDAR_SCOPE } from '../adapters/googleCalendarHttp.js';
import { UnifiedScheduleStore } from '../adapters/unifiedScheduleStore.js';
import { createCalendarTestRuntime } from './calendarRuntime.js';

const ID = '01ARZ3NDEKTSV4RRFFQ69G5FAV';
it('GH-208 AC-4 does not send an event while its local conflict is unresolved', async () => {
  const root = await mkdtemp(join(tmpdir(), 'gh208-conflict-'));
  try {
    const fetch = vi.fn(
      async (_url: string, _init?: RequestInit) => new Response('', { status: 500 }),
    );
    const runtime = await createCalendarTestRuntime({
      root,
      calendarId: 'dedicated-test',
      verify: async () => ({
        calendarId: 'dedicated-test',
        primary: false,
        role: 'owner',
        appCreated: true,
        scope: GOOGLE_CALENDAR_SCOPE,
      }),
      fetch,
      createId: () => ID,
    });
    expect(
      (
        await runtime.app.request('/api/schedule/events', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ title: 'local', date: '2026-12-01' }),
        })
      ).status,
    ).toBe(201);
    const store = new UnifiedScheduleStore(root);
    expect(
      await store.runExclusive((tx) => tx.applyRemoteOrRecord('conflict-1', ID, 0, null)),
    ).toBe('conflict');
    expect(await runtime.send(ID)).toBe('conflict');
    expect(fetch).not.toHaveBeenCalled();
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
