import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { serializeEvent, validateEventInput } from '../../core/schedule/event.js';
import { GOOGLE_CALENDAR_SCOPE } from '../adapters/googleCalendarHttp.js';
import { UnifiedScheduleStore } from '../adapters/unifiedScheduleStore.js';
import { createCalendarTestRuntime } from './calendarRuntime.js';

const ID = '01ARZ3NDEKTSV4RRFFQ69G5FAV';
const ID2 = '01ARZ3NDEKTSV4RRFFQ69G5FAW';
const legacy = {
  id: ID,
  ...validateEventInput({ title: 'legacy', date: '2026-12-01', endDate: '2026-12-02' }),
};

function fakeCalendar() {
  const events = new Map<string, Record<string, unknown>>();
  const calls: string[] = [];
  let version = 0;
  let lost = false;
  const nextTag = () => `"version-${++version}"`;
  return {
    calls,
    loseInsert() {
      lost = true;
    },
    directCreate(id: string) {
      events.set(id, {
        id,
        etag: nextTag(),
        summary: 'direct',
        start: { date: '2026-12-04' },
        end: { date: '2026-12-06' },
      });
    },
    edit(id: string, title: string) {
      const current = events.get(id);
      if (!current) throw new Error('missing remote');
      events.set(id, { ...current, summary: title, etag: nextTag() });
    },
    cancel(id: string) {
      events.set(id, { id, status: 'cancelled' });
    },
    async fetch(address: string, init?: RequestInit): Promise<Response> {
      const url = new URL(address);
      const method = init?.method ?? 'GET';
      const suffix = url.pathname.split('/').at(-1) ?? '';
      calls.push(method);
      if (method === 'GET' && suffix === 'events') {
        const values = [...events.values()];
        if (url.searchParams.get('pageToken') === 'p2')
          return Response.json({ items: values, nextSyncToken: `cursor-${version}` });
        return Response.json({ items: values.slice(0, 1), nextPageToken: 'p2' });
      }
      if (method === 'GET') {
        const value = events.get(suffix);
        return value ? Response.json(value) : new Response('', { status: 404 });
      }
      if (method === 'POST') {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        const id = String(body.id);
        if (events.has(id)) return new Response('', { status: 409 });
        const value = { ...body, etag: nextTag() };
        events.set(id, value);
        if (lost) {
          lost = false;
          throw new Error('synthetic loss');
        }
        return Response.json(value);
      }
      const current = events.get(suffix);
      if (!current || new Headers(init?.headers).get('if-match') !== current.etag)
        return new Response('', { status: 412 });
      if (method === 'DELETE') {
        events.set(suffix, { id: suffix, status: 'cancelled' });
        return new Response(null, { status: 204 });
      }
      if (method === 'PATCH') {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        if (body.location === null) delete body.location;
        const value = { ...current, ...body, etag: nextTag() };
        events.set(suffix, value);
        return Response.json(value);
      }
      throw new Error('unexpected fake request');
    },
  };
}

it('NOR-258 AC-22: isolated server transition, bidirectional sync, conflict and backup restore', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'calendar-transition-'));
  const restoredRoot = await mkdtemp(path.join(tmpdir(), 'calendar-transition-restore-'));
  try {
    await mkdir(path.join(root, 'schedule'));
    const source = serializeEvent(legacy);
    await writeFile(path.join(root, 'schedule', `${ID}.md`), source);
    const remote = fakeCalendar();
    const proof = {
      calendarId: 'dedicated-test',
      primary: false,
      role: 'owner',
      appCreated: true,
      scope: GOOGLE_CALENDAR_SCOPE,
    };
    const ids = [ID2];
    const options = {
      root,
      calendarId: proof.calendarId,
      verify: async () => proof,
      fetch: remote.fetch,
      createId: () => ids.shift() ?? 'invalid',
    };
    const first = await createCalendarTestRuntime(options);
    expect(await (await first.app.request(`/api/schedule/events/${ID}`)).json()).toMatchObject({
      title: 'legacy',
      endDate: '2026-12-02',
    });
    expect(await readFile(path.join(root, 'schedule', `${ID}.md`), 'utf8')).toBe(source);
    remote.loseInsert();
    await expect(first.send(ID)).rejects.toThrow();
    const runtime = await createCalendarTestRuntime(options);
    expect(await runtime.send(ID)).toBe('sent');
    expect(remote.calls.filter((method) => method === 'POST')).toHaveLength(1);
    remote.directCreate('direct-id');
    expect(await runtime.sync()).toBe('synced');
    expect(await (await runtime.app.request(`/api/schedule/events/${ID2}`)).json()).toMatchObject({
      title: 'direct',
      endDate: '2026-12-05',
    });
    const store = new UnifiedScheduleStore(root);
    const linked = await store.inspect(ID);
    if (!linked?.sync) throw new Error('missing outgoing mapping');
    remote.edit(linked.sync.id, 'remote conflict');
    expect(
      (
        await runtime.app.request(`/api/schedule/events/${ID}`, {
          method: 'PUT',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            scope: 'all',
            occurrenceDate: '2026-12-01',
            event: { title: 'local choice', date: '2026-12-01', endDate: '2026-12-02' },
          }),
        })
      ).status,
    ).toBe(200);
    expect(await runtime.send(ID)).toBe('conflict');
    const conflict = await runtime.reconcile(ID);
    if (conflict.kind !== 'conflict') throw new Error('missing conflict');
    expect(await runtime.resolve(conflict.conflictId, 'local')).toBe('resolved');
    expect(await runtime.send(ID)).toBe('sent');
    remote.edit('direct-id', 'remote changed');
    expect(await runtime.sync()).toBe('synced');
    expect(await store.read(ID2)).toMatchObject({ title: 'remote changed' });
    expect(
      (
        await runtime.app.request(`/api/schedule/events/${ID}?scope=all&date=2026-12-01`, {
          method: 'DELETE',
        })
      ).status,
    ).toBe(204);
    expect(await runtime.send(ID)).toBe('sent');
    remote.cancel('direct-id');
    expect(await runtime.sync()).toBe('synced');
    expect(await runtime.sync()).toBe('synced');
    expect(await store.inspect(ID)).toMatchObject({ deleted: true, remoteDeleted: true });
    expect(await store.inspect(ID2)).toMatchObject({ deleted: true, remoteDeleted: true });
    const backup = await store.exportBackup();
    await new UnifiedScheduleStore(restoredRoot).restoreBackup(backup);
    const restored = await createCalendarTestRuntime({ ...options, root: restoredRoot });
    expect((await restored.app.request(`/api/schedule/events/${ID}`)).status).toBe(404);
    expect((await restored.app.request(`/api/schedule/events/${ID2}`)).status).toBe(404);
    expect(
      await new UnifiedScheduleStore(restoredRoot).readConflict(conflict.conflictId),
    ).toMatchObject({ resolution: 'local' });
    expect(await restored.sync()).toBe('synced');
    expect((await new UnifiedScheduleStore(restoredRoot).list()).events).toHaveLength(0);
    expect(await readFile(path.join(root, 'schedule', `${ID}.md`), 'utf8')).toBe(source);
  } finally {
    await rm(root, { recursive: true, force: true });
    await rm(restoredRoot, { recursive: true, force: true });
  }
}, 15000);
