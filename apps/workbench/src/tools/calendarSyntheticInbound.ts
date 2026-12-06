import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { GOOGLE_CALENDAR_SCOPE } from '../server/adapters/googleCalendarHttp.js';
import { UnifiedScheduleStore } from '../server/adapters/unifiedScheduleStore.js';
import { createCalendarTestRuntime } from '../server/testing/calendarRuntime.js';

export async function runSyntheticInboundSmoke(): Promise<{
  inbound: number;
  incrementalItems: number;
  reopened: boolean;
  conflict: string;
  remaining: number;
}> {
  const root = await mkdtemp(join(tmpdir(), 'workbench-inbound-smoke-'));
  const events = new Map<string, Record<string, unknown>>();
  const tracked = new Set<string>();
  const changes = new Map<string, number>();
  const pageCounts: number[] = [];
  const seenTokens: Array<string | null> = [];
  let version = 0;
  let nextId = 0;
  const tag = () => `"v${++version}"`;
  const add = (id: string, event: Record<string, unknown>) => {
    tracked.add(id);
    events.set(id, { id, ...event, etag: tag() });
    changes.set(id, version);
  };
  const change = (id: string, title: string) => {
    const value = events.get(id);
    if (!value || !tracked.has(id)) throw new Error('synthetic record missing');
    events.set(id, { ...value, summary: title, etag: tag() });
    changes.set(id, version);
  };
  try {
    const options = {
      root,
      calendarId: 'synthetic-test',
      createId: () => `01ARZ3NDEKTSV4RRFFQ69G5F${String(nextId++).padStart(2, '0')}`,
      verify: async () => ({
        calendarId: 'synthetic-test',
        primary: false,
        role: 'owner',
        appCreated: true,
        scope: GOOGLE_CALENDAR_SCOPE,
      }),
      fetch: async (address: string, init?: RequestInit): Promise<Response> => {
        const url = new URL(address);
        const base = '/calendar/v3/calendars/synthetic-test/events';
        if (
          url.origin !== 'https://www.googleapis.com' ||
          !(url.pathname === base || url.pathname.startsWith(`${base}/`))
        )
          throw new Error('invalid synthetic request');
        const method = init?.method ?? 'GET';
        if (method === 'GET' && url.pathname === base) {
          const cursor = url.searchParams.get('syncToken');
          seenTokens.push(cursor);
          const match = cursor === null ? null : /^cursor-(\d+)$/u.exec(cursor);
          if (cursor !== null && (!match || Number(match[1]) > version))
            return new Response(null, { status: 410 });
          const since = match ? Number(match[1]) : -1;
          const items = [...events.entries()]
            .filter(([id]) => (changes.get(id) ?? 0) > since)
            .map(([, value]) => value);
          pageCounts.push(items.length);
          return Response.json({ items, nextSyncToken: `cursor-${version}` });
        }
        const id = url.pathname.slice(base.length + 1);
        const previous = events.get(id);
        if (method === 'GET')
          return previous ? Response.json(previous) : new Response(null, { status: 404 });
        if (
          !previous ||
          !tracked.has(id) ||
          new Headers(init?.headers).get('if-match') !== previous.etag
        )
          return new Response(null, { status: 412 });
        if (method === 'PATCH') {
          const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
          if (body.location === null) delete body.location;
          const updated = { ...previous, ...body, etag: tag() };
          events.set(id, updated);
          changes.set(id, version);
          return Response.json(updated);
        }
        return new Response(null, { status: 405 });
      },
    };
    add('fixture-allday', {
      summary: 'Synthetic inbound all-day',
      start: { date: '2026-12-01' },
      end: { date: '2026-12-03' },
    });
    add('fixture-timed', {
      summary: 'Synthetic inbound timed',
      start: { dateTime: '2026-12-03T10:00:00Z', timeZone: 'UTC' },
      end: { dateTime: '2026-12-03T11:00:00Z', timeZone: 'UTC' },
    });
    let runtime = await createCalendarTestRuntime(options);
    if ((await runtime.sync()) !== 'synced') throw new Error('synthetic initial sync failed');
    const reopenedStore = new UnifiedScheduleStore(root);
    const initial = await reopenedStore.list();
    const allDay = initial.events.find((event) => event.title === 'Synthetic inbound all-day');
    const timed = initial.events.find((event) => event.title === 'Synthetic inbound timed');
    if (!allDay || !timed || allDay.endDate !== '2026-12-02' || timed.time !== '10:00')
      throw new Error('synthetic import failed');
    runtime = await createCalendarTestRuntime(options);
    change('fixture-allday', 'Synthetic all-day updated');
    if (
      (await runtime.sync()) !== 'synced' ||
      pageCounts[1] !== 1 ||
      (await reopenedStore.read(timed.id))?.title !== 'Synthetic inbound timed'
    )
      throw new Error('synthetic delta failed');
    change('fixture-timed', 'Synthetic timed updated');
    if ((await runtime.sync()) !== 'synced') throw new Error('synthetic incremental sync failed');
    if (
      (await reopenedStore.read(allDay.id))?.title !== 'Synthetic all-day updated' ||
      (await reopenedStore.read(timed.id))?.title !== 'Synthetic timed updated'
    )
      throw new Error('synthetic update missing');
    if (seenTokens[0] !== null || !seenTokens[1]) throw new Error('synthetic cursor missing');
    const edit = await runtime.app.request(`/api/schedule/events/${timed.id}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        scope: 'all',
        occurrenceDate: timed.date,
        event: {
          title: 'Synthetic offline edit',
          date: timed.date,
          time: '10:00',
          endTime: '11:00',
        },
      }),
    });
    if (
      !edit.ok ||
      (await new UnifiedScheduleStore(root).read(timed.id))?.title !== 'Synthetic offline edit'
    )
      throw new Error('synthetic offline edit missing');
    change('fixture-timed', 'Synthetic remote conflict');
    if ((await runtime.send(timed.id)) !== 'conflict')
      throw new Error('synthetic conflict missing');
    const conflict = await runtime.reconcile(timed.id);
    if (conflict.kind !== 'conflict') throw new Error('synthetic conflict missing');
    if (
      (await reopenedStore.read(timed.id))?.title !== 'Synthetic offline edit' ||
      events.get('fixture-timed')?.summary !== 'Synthetic remote conflict'
    )
      throw new Error('synthetic conflict lost data');
    if (
      (await runtime.resolve(conflict.conflictId, 'local')) !== 'resolved' ||
      (await runtime.send(timed.id)) !== 'sent'
    )
      throw new Error('synthetic conflict resolution failed');
    if (events.get('fixture-timed')?.summary !== 'Synthetic offline edit')
      throw new Error('synthetic local resolution missing');
    const history = await new UnifiedScheduleStore(root).readConflict(conflict.conflictId);
    if (
      history?.resolution !== 'local' ||
      history.local?.title !== 'Synthetic offline edit' ||
      history.remote?.title !== 'Synthetic remote conflict'
    )
      throw new Error('synthetic conflict history missing');
    for (const id of tracked) {
      events.set(id, { id, status: 'cancelled' });
      changes.set(id, ++version);
    }
    if ((await runtime.sync()) !== 'synced') throw new Error('synthetic deletion sync failed');
    if (
      (await reopenedStore.read(allDay.id)) !== null ||
      (await reopenedStore.read(timed.id)) !== null
    )
      throw new Error('synthetic deletion missing');
    for (const id of tracked) events.delete(id);
    return {
      inbound: 2,
      incrementalItems: pageCounts[1] ?? 0,
      reopened: true,
      conflict: 'local',
      remaining: events.size,
    };
  } finally {
    for (const id of tracked) events.delete(id);
    await rm(root, { recursive: true, force: true });
  }
}
