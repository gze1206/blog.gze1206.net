import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { GoogleCalendarHttp } from './googleCalendarHttp.js';
import { UnifiedScheduleStore } from './unifiedScheduleStore.js';
import { createScheduleRoutes } from '../routes/schedule.js';
import { syncGoogleInbound } from './googleCalendarInbound.js';

const ID = '01ARZ3NDEKTSV4RRFFQ69G5FAV';
const ID2 = '01ARZ3NDEKTSV4RRFFQ69G5FAW';
const event = (id: string, title: string) => ({
  id,
  etag: '"opaque-a"',
  summary: title,
  start: { date: '2026-12-01' },
  end: { date: '2026-12-02' },
});

it('NOR-258 AC-22: HTTP pages commit only together and 410 refetch preserves explicit deletions', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'google-inbound-'));
  try {
    const store = new UnifiedScheduleStore(root);
    await store.migrate();
    const one = event('remote-one', 'one');
    const two = event('remote-two', 'two');
    const cancelled = { id: 'remote-one', status: 'cancelled' };
    let mode: 'fail' | 'initial' | 'expired' = 'fail';
    const requests: string[] = [];
    const fetch = async (address: string) => {
      const url = new URL(address);
      requests.push(`${url.pathname}?${url.searchParams.toString()}`);
      const suffix = url.pathname.split('/').at(-1);
      if (suffix === 'remote-one') return Response.json(mode === 'expired' ? cancelled : one);
      if (suffix === 'remote-two') return Response.json(two);
      if (mode === 'expired' && url.searchParams.has('syncToken'))
        return new Response('', { status: 410 });
      if (mode === 'expired')
        return Response.json({ items: [cancelled, two], nextSyncToken: 'cursor-2' });
      if (url.searchParams.get('pageToken') === 'p2') {
        if (mode === 'fail') return new Response('', { status: 503 });
        return Response.json({ items: [one, two], nextSyncToken: 'cursor-1' });
      }
      return Response.json({ items: [one], nextPageToken: 'p2' });
    };
    const provider = new GoogleCalendarHttp({
      calendarId: 'dedicated-test',
      accessToken: async () => 'synthetic',
      timeZone: 'UTC',
      fetch,
    });
    expect(typeof syncGoogleInbound).toBe('function');
    await expect(syncGoogleInbound(store, provider, () => ID)).rejects.toThrow();
    expect(await store.getGoogleCursor('dedicated-test')).toBeNull();
    expect((await store.list()).events).toHaveLength(0);
    mode = 'initial';
    const ids = [ID, ID2];
    expect(
      await syncGoogleInbound(
        new UnifiedScheduleStore(root),
        provider,
        () => ids.shift() ?? 'invalid',
      ),
    ).toBe('synced');
    expect((await store.list()).events.map((value) => value.title).sort()).toEqual(['one', 'two']);
    expect(await store.getGoogleCursor('dedicated-test')).toBe('cursor-1');
    mode = 'expired';
    expect(await syncGoogleInbound(new UnifiedScheduleStore(root), provider, () => 'invalid')).toBe(
      'synced',
    );
    expect(await store.getGoogleCursor('dedicated-test')).toBe('cursor-2');
    const app = createScheduleRoutes(store, { createId: () => 'invalid' });
    expect((await app.request(`/api/schedule/events/${ID}`)).status).toBe(404);
    expect((await app.request(`/api/schedule/events/${ID2}`)).status).toBe(200);
    expect(await store.inspect(ID)).toMatchObject({ deleted: true, remoteDeleted: true });
    expect(requests.some((request) => request.includes('syncToken=cursor-1'))).toBe(true);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
