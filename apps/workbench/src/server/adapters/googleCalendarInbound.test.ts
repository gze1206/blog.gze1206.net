import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { GoogleCalendarHttp } from './googleCalendarHttp.js';
import { UnifiedScheduleStore } from './unifiedScheduleStore.js';
import { createScheduleRoutes } from '../routes/schedule.js';
import { syncGoogleInbound } from './googleCalendarInbound.js';
import { sendGoogleEvent } from './googleCalendarOutbound.js';
import { reconcileGoogleEvent, resolveGoogleEvent } from './googleCalendarReconcile.js';

const ID = '01ARZ3NDEKTSV4RRFFQ69G5FAV';
const ID2 = '01ARZ3NDEKTSV4RRFFQ69G5FAW';
const event = (id: string, title: string) => ({
  id,
  etag: '"opaque-a"',
  summary: title,
  start: { date: '2026-12-01' },
  end: { date: '2026-12-02' },
});

it('NOR-258 AC-22: a stale cancellation contradicted by a fresh GET cannot delete or advance the cursor', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'google-inbound-stale-'));
  try {
    const store = new UnifiedScheduleStore(root);
    await store.migrate();
    const live = event('remote-one', 'one');
    let cancelled = false;
    const fetch = async (address: string) => {
      const url = new URL(address);
      if (url.pathname.endsWith('/remote-one')) return Response.json(live);
      return Response.json(
        cancelled
          ? { items: [{ id: 'remote-one', status: 'cancelled' }], nextSyncToken: 'second' }
          : { items: [live], nextSyncToken: 'first' },
      );
    };
    const provider = new GoogleCalendarHttp({
      calendarId: 'dedicated-test',
      accessToken: async () => 'synthetic',
      timeZone: 'UTC',
      fetch,
    });
    expect(await syncGoogleInbound(store, provider, () => ID)).toBe('synced');
    cancelled = true;
    const reasons: string[] = [];
    expect(
      await syncGoogleInbound(
        new UnifiedScheduleStore(root),
        provider,
        () => ID2,
        (reason) => reasons.push(reason),
      ),
    ).toBe('deferred');
    expect(reasons).toEqual(['REMOTE_UNCONFIRMED']);
    expect(await store.getGoogleCursor('dedicated-test')).toBe('first');
    expect(await store.read(ID)).toMatchObject({ title: 'one' });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it('NOR-258 AC-22: a local edit blocks a whole fetched batch and leaves its cursor unchanged', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'google-inbound-conflict-'));
  try {
    const store = new UnifiedScheduleStore(root);
    await store.migrate();
    const one = event('remote-one', 'one');
    const two = event('remote-two', 'two');
    const cancelled = { id: 'remote-one', status: 'cancelled' };
    let changed = false;
    const pageQueries: string[] = [];
    const fetch = async (address: string) => {
      const url = new URL(address);
      const suffix = url.pathname.split('/').at(-1);
      if (suffix === 'remote-one') return Response.json(changed ? cancelled : one);
      if (suffix === 'remote-two') return Response.json(two);
      pageQueries.push(url.searchParams.toString());
      return Response.json(
        changed
          ? url.searchParams.get('pageToken') === 'p2'
            ? { items: [cancelled], nextSyncToken: 'next' }
            : { items: [two], nextPageToken: 'p2' }
          : { items: [one], nextSyncToken: 'first' },
      );
    };
    const provider = new GoogleCalendarHttp({
      calendarId: 'dedicated-test',
      accessToken: async () => 'synthetic',
      timeZone: 'UTC',
      fetch,
    });
    expect(await syncGoogleInbound(store, provider, () => ID)).toBe('synced');
    const app = createScheduleRoutes(store, { createId: () => ID2 });
    expect(
      (
        await app.request(`/api/schedule/events/${ID}`, {
          method: 'PUT',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            scope: 'all',
            occurrenceDate: '2026-12-01',
            event: { title: 'local edit', date: '2026-12-01' },
          }),
        })
      ).status,
    ).toBe(200);
    changed = true;
    const reasons: string[] = [];
    expect(
      await syncGoogleInbound(
        new UnifiedScheduleStore(root),
        provider,
        () => ID2,
        (reason) => reasons.push(reason),
      ),
    ).toBe('deferred');
    expect(reasons).toEqual(['STORE_CONFLICT']);
    expect(await store.getGoogleCursor('dedicated-test')).toBe('first');
    expect(await store.read(ID)).toMatchObject({ title: 'local edit' });
    expect(await store.read(ID2)).toBeNull();
    expect((await store.list()).events).toHaveLength(1);
    expect(
      pageQueries.some(
        (query) => query.includes('syncToken=first') && query.includes('pageToken=p2'),
      ),
    ).toBe(true);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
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
    let missing = false;
    const requests: string[] = [];
    const fetch = async (address: string) => {
      const url = new URL(address);
      requests.push(`${url.pathname}?${url.searchParams.toString()}`);
      const suffix = url.pathname.split('/').at(-1);
      if (suffix === 'remote-one') return Response.json(mode === 'expired' ? cancelled : one);
      if (suffix === 'remote-two')
        return missing ? new Response('', { status: 404 }) : Response.json(two);
      if (mode === 'expired' && url.searchParams.has('syncToken'))
        return new Response('', { status: 410 });
      if (mode === 'expired')
        return Response.json({ items: [cancelled], nextSyncToken: 'cursor-2' });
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
    missing = true;
    expect(await syncGoogleInbound(new UnifiedScheduleStore(root), provider, () => 'invalid')).toBe(
      'synced',
    );
    expect(await store.getGoogleCursor('dedicated-test')).toBe('cursor-2');
    expect((await store.list()).events).toHaveLength(1);
    missing = false;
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

it('NOR-258 AC-22: missing mapped event does not block unrelated full sync changes', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'google-inbound-missing-'));
  try {
    const store = new UnifiedScheduleStore(root);
    await store.migrate();
    const one = event('remote-one', 'one');
    const two = event('remote-two', 'two');
    const changed = { ...two, etag: '"opaque-b"', summary: 'updated' };
    let expired = false;
    let recovered = false;
    const fetch = async (address: string) => {
      const url = new URL(address);
      const suffix = url.pathname.split('/').at(-1);
      if (suffix === 'remote-one')
        return expired ? new Response('', { status: 404 }) : Response.json(one);
      if (suffix === 'remote-two') return Response.json(expired ? changed : two);
      if (recovered && url.searchParams.has('syncToken'))
        return Response.json({ items: [], nextSyncToken: 'third' });
      if (expired && url.searchParams.has('syncToken')) return new Response('', { status: 410 });
      return Response.json(
        expired
          ? { items: [changed], nextSyncToken: 'second' }
          : { items: [one, two], nextSyncToken: 'first' },
      );
    };
    const provider = new GoogleCalendarHttp({
      calendarId: 'dedicated-test',
      accessToken: async () => 'synthetic',
      timeZone: 'UTC',
      fetch,
    });
    const ids = [ID, ID2];
    expect(await syncGoogleInbound(store, provider, () => ids.shift() ?? 'invalid')).toBe('synced');
    expired = true;
    expect(await syncGoogleInbound(new UnifiedScheduleStore(root), provider, () => 'invalid')).toBe(
      'synced',
    );
    expect(await store.getGoogleCursor('dedicated-test')).toBe('second');
    expect(await store.read(ID)).toMatchObject({ title: 'one' });
    expect(await store.read(ID2)).toMatchObject({ title: 'updated' });
    expect(
      (await store.listGoogleBindings('dedicated-test')).find(
        (binding) => binding.remoteId === 'remote-one',
      )?.missing,
    ).toBe(true);
    expired = false;
    recovered = true;
    expect(await syncGoogleInbound(new UnifiedScheduleStore(root), provider, () => 'invalid')).toBe(
      'synced',
    );
    expect(
      (await store.listGoogleBindings('dedicated-test')).find(
        (binding) => binding.remoteId === 'remote-one',
      )?.missing,
    ).toBe(false);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it.each(['local', 'remote', 'remote-change', 'local-change', 'auth'] as const)(
  'NOR-258 AC-22: divergent reappearance preserves conflict for %s resolution',
  async (choice) => {
    const root = await mkdtemp(path.join(tmpdir(), 'google-reappear-pending-'));
    try {
      const store = new UnifiedScheduleStore(root);
      await store.migrate();
      const one = event('remote-one', 'one');
      const two = event('remote-two', 'two');
      const changed = { ...two, etag: '"opaque-b"', summary: 'updated' };
      const diverged = { ...one, etag: '"opaque-c"', summary: 'remote edit' };
      let phase = 0;
      let resolving = false;
      let resolveGets = 0;
      const fetch = async (address: string) => {
        const url = new URL(address);
        if (url.pathname.endsWith('/remote-one') && resolving) {
          resolveGets++;
          if (choice === 'local-change' && resolveGets === 1)
            await store.runExclusive(async (tx) => {
              const local = await tx.read(ID);
              if (!local) throw new Error('missing fixture');
              await tx.write({ ...local, title: 'later local' });
            });
          if (choice === 'remote-change' && resolveGets === 2)
            return Response.json({ ...diverged, etag: '"opaque-d"', summary: 'later remote' });
        }
        if (url.pathname.endsWith('/remote-one'))
          return phase === 1
            ? new Response('', { status: 404 })
            : phase === 4
              ? new Response('', { status: 401 })
              : Response.json(
                  phase === 3
                    ? { ...diverged, etag: '"opaque-d"', summary: 'later remote' }
                    : phase === 2
                      ? diverged
                      : one,
                );
        if (url.pathname.endsWith('/remote-two')) return Response.json(phase === 2 ? changed : two);
        if (phase === 1 && url.searchParams.has('syncToken'))
          return new Response('', { status: 410 });
        return Response.json(
          phase === 0
            ? { items: [one, two], nextSyncToken: 'first' }
            : phase === 1
              ? { items: [two], nextSyncToken: 'second' }
              : { items: [changed], nextSyncToken: 'third' },
        );
      };
      const provider = new GoogleCalendarHttp({
        calendarId: 'dedicated-test',
        accessToken: async () => 'synthetic',
        timeZone: 'UTC',
        fetch,
      });
      const ids = [ID, ID2];
      expect(await syncGoogleInbound(store, provider, () => ids.shift() ?? 'invalid')).toBe(
        'synced',
      );
      phase = 1;
      expect(await syncGoogleInbound(store, provider, () => 'invalid')).toBe('synced');
      await store.runExclusive(async (tx) => {
        const local = await tx.read(ID);
        if (!local) throw new Error('missing fixture');
        await tx.write({ ...local, title: 'local pending' });
        await tx.setPending(ID, 'update');
      });
      phase = 2;
      expect(
        await syncGoogleInbound(new UnifiedScheduleStore(root), provider, () => 'invalid'),
      ).toBe('synced');
      expect(await store.getGoogleCursor('dedicated-test')).toBe('third');
      expect(await store.read(ID)).toMatchObject({ title: 'local pending' });
      expect(await store.read(ID2)).toMatchObject({ title: 'updated' });
      expect((await store.listGoogleBindings('dedicated-test'))[0]?.missing).toBe(true);
      const restarted = new UnifiedScheduleStore(root);
      const conflict = await reconcileGoogleEvent(restarted, provider, ID);
      expect(conflict.kind).toBe('conflict');
      if (conflict.kind !== 'conflict') throw new Error('missing conflict');
      expect(await new UnifiedScheduleStore(root).readConflict(conflict.conflictId)).toMatchObject({
        local: { title: 'local pending' },
        remote: { title: 'remote edit' },
        resolution: null,
      });
      expect(await reconcileGoogleEvent(restarted, provider, ID)).toEqual(conflict);
      if (choice === 'auth') phase = 4;
      resolving = true;
      if (choice === 'auth') {
        await expect(
          resolveGoogleEvent(
            new UnifiedScheduleStore(root),
            provider,
            conflict.conflictId,
            'remote',
          ),
        ).rejects.toThrow('unauthorized');
      } else {
        expect(
          await resolveGoogleEvent(
            new UnifiedScheduleStore(root),
            provider,
            conflict.conflictId,
            choice === 'local' ? 'local' : 'remote',
          ),
        ).toBe(choice === 'local' || choice === 'remote' ? 'resolved' : 'stale');
      }
      if (choice !== 'local' && choice !== 'remote') {
        expect(
          (await new UnifiedScheduleStore(root).readConflict(conflict.conflictId))?.resolution,
        ).toBeNull();
        expect((await restarted.listGoogleBindings('dedicated-test'))[0]?.missing).toBe(true);
        expect((await restarted.read(ID))?.title).toBe(
          choice === 'local-change' ? 'later local' : 'local pending',
        );
        return;
      }
      expect(await restarted.read(ID)).toMatchObject({
        title: choice === 'local' ? 'local pending' : 'remote edit',
      });
      expect((await restarted.inspect(ID))?.pending).toBe(choice === 'local' ? 'update' : null);
      expect((await restarted.listGoogleBindings('dedicated-test'))[0]?.missing).toBe(false);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  },
);

it.each(['PATCH', 'DELETE'] as const)(
  'NOR-258 AC-22: in-flight %s receipt cannot erase a missing event intent',
  async (method) => {
    const root = await mkdtemp(path.join(tmpdir(), 'google-missing-race-'));
    try {
      const store = new UnifiedScheduleStore(root);
      await store.migrate();
      const one = event('remote-one', 'one');
      let missing = false;
      let release: () => void = () => {
        throw new Error('not waiting');
      };
      let started: () => void = () => {
        throw new Error('not started');
      };
      const startedPromise = new Promise<void>((resolve) => {
        started = resolve;
      });
      const releasePromise = new Promise<void>((resolve) => {
        release = resolve;
      });
      const fetch = async (address: string, init?: RequestInit) => {
        const url = new URL(address);
        if (init?.method === method) {
          started();
          await releasePromise;
          return method === 'PATCH'
            ? Response.json({ ...one, etag: '"opaque-b"', summary: 'local' })
            : new Response(null, { status: 204 });
        }
        if (url.pathname.endsWith('/remote-one'))
          return missing ? new Response('', { status: 404 }) : Response.json(one);
        if (missing && url.searchParams.has('syncToken')) return new Response('', { status: 410 });
        return Response.json(
          missing
            ? { items: [], nextSyncToken: 'second' }
            : { items: [one], nextSyncToken: 'first' },
        );
      };
      const provider = new GoogleCalendarHttp({
        calendarId: 'dedicated-test',
        accessToken: async () => 'synthetic',
        timeZone: 'UTC',
        fetch,
      });
      expect(await syncGoogleInbound(store, provider, () => ID)).toBe('synced');
      await store.runExclusive(async (tx) => {
        const local = await tx.read(ID);
        if (!local) throw new Error('missing fixture');
        if (method === 'DELETE') await tx.remove(ID);
        else await tx.write({ ...local, title: 'local' });
      });
      const outbound = sendGoogleEvent(store, provider, ID);
      await startedPromise;
      missing = true;
      expect(
        await syncGoogleInbound(new UnifiedScheduleStore(root), provider, () => 'invalid'),
      ).toBe('synced');
      release();
      expect(await outbound).toBe('uncertain');
      const restarted = new UnifiedScheduleStore(root);
      const entry = await restarted.inspect(ID);
      expect(entry?.pending).toBe(method === 'PATCH' ? 'update' : 'delete');
      expect(method === 'PATCH' ? entry?.outbox : entry?.lifecycle).toBeTruthy();
      expect((await restarted.listGoogleBindings('dedicated-test'))[0]?.missing).toBe(true);
      missing = false;
      const reconciliation = await reconcileGoogleEvent(restarted, provider, ID);
      expect(reconciliation.kind).toBe('conflict');
      if (reconciliation.kind !== 'conflict') throw new Error('conflict missing');
      const conflict = await restarted.readConflict(reconciliation.conflictId);
      expect(conflict?.resolution).toBeNull();
      expect(
        await syncGoogleInbound(new UnifiedScheduleStore(root), provider, () => 'invalid'),
      ).toBe('synced');
      expect(await new UnifiedScheduleStore(root).readConflict(reconciliation.conflictId)).toEqual(
        conflict,
      );
      expect(
        await resolveGoogleEvent(
          new UnifiedScheduleStore(root),
          provider,
          reconciliation.conflictId,
          'local',
        ),
      ).toBe('resolved');
      const resolved = await new UnifiedScheduleStore(root).inspect(ID);
      expect(resolved?.pending).toBe(method === 'PATCH' ? 'update' : 'delete');
      expect((await restarted.listGoogleBindings('dedicated-test'))[0]?.missing).toBe(false);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  },
);

it('NOR-258 AC-22: staged missing status rolls back with a conflicting full sync batch', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'google-missing-rollback-'));
  try {
    const store = new UnifiedScheduleStore(root);
    await store.migrate();
    const one = event('remote-one', 'one');
    const two = event('remote-two', 'two');
    const changed = { ...two, etag: '"opaque-b"', summary: 'remote update' };
    let expired = false;
    const fetch = async (address: string) => {
      const url = new URL(address);
      if (url.pathname.endsWith('/remote-one'))
        return expired ? new Response('', { status: 410 }) : Response.json(one);
      if (url.pathname.endsWith('/remote-two')) return Response.json(expired ? changed : two);
      if (expired && url.searchParams.has('syncToken')) return new Response('', { status: 410 });
      return Response.json(
        expired
          ? { items: [changed], nextSyncToken: 'second' }
          : { items: [one, two], nextSyncToken: 'first' },
      );
    };
    const provider = new GoogleCalendarHttp({
      calendarId: 'dedicated-test',
      accessToken: async () => 'synthetic',
      timeZone: 'UTC',
      fetch,
    });
    const ids = [ID, ID2];
    expect(await syncGoogleInbound(store, provider, () => ids.shift() ?? 'invalid')).toBe('synced');
    await store.runExclusive(async (tx) => {
      const local = await tx.read(ID2);
      if (!local) throw new Error('missing fixture');
      await tx.write({ ...local, title: 'local edit' });
    });
    expired = true;
    expect(await syncGoogleInbound(new UnifiedScheduleStore(root), provider, () => 'invalid')).toBe(
      'deferred',
    );
    const restarted = new UnifiedScheduleStore(root);
    expect(await restarted.getGoogleCursor('dedicated-test')).toBe('first');
    expect((await restarted.listGoogleBindings('dedicated-test'))[0]?.missing).toBeUndefined();
    expect(await restarted.read(ID2)).toMatchObject({ title: 'local edit' });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it('classifies documented normal metadata and reports unsupported shapes without exposing values', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'google-inbound-diagnostic-'));
  try {
    const store = new UnifiedScheduleStore(root);
    await store.migrate();
    const normal = {
      id: 'synthetic',
      etag: '"version"',
      status: 'confirmed',
      kind: 'calendar#event',
      created: '2026-12-01T00:00:00Z',
      updated: '2026-12-01T00:00:00Z',
      htmlLink: 'https://example.invalid/',
      creator: { self: true },
      organizer: { self: true },
      iCalUID: 'synthetic@example.invalid',
      sequence: 0,
      reminders: { useDefault: true },
      eventType: 'default',
      summary: 'Synthetic inbound timed',
      start: { dateTime: '2026-12-03T19:00:00+09:00', timeZone: 'Asia/Seoul' },
      end: { dateTime: '2026-12-03T20:00:00+09:00', timeZone: 'Asia/Seoul' },
    };
    let unsupported = true;
    const provider = new GoogleCalendarHttp({
      calendarId: 'dedicated-test',
      accessToken: async () => 'synthetic',
      timeZone: 'UTC',
      fetch: async (address) => {
        const value = unsupported ? { ...normal, transparency: 'transparent' } : normal;
        return Response.json(
          new URL(address).pathname.endsWith('/synthetic')
            ? value
            : { items: [value], nextSyncToken: 'cursor' },
        );
      },
    });
    const reasons: string[] = [];
    expect(
      await syncGoogleInbound(
        store,
        provider,
        () => ID,
        (reason) => reasons.push(reason),
      ),
    ).toBe('deferred');
    expect(reasons).toEqual(['SHAPE_LIST_SEMANTICS']);
    expect(await store.getGoogleCursor('dedicated-test')).toBeNull();
    const getOnly = new GoogleCalendarHttp({
      calendarId: 'dedicated-test',
      accessToken: async () => 'synthetic',
      timeZone: 'UTC',
      fetch: async (address) =>
        Response.json(
          new URL(address).pathname.endsWith('/synthetic')
            ? { ...normal, transparency: 'transparent' }
            : { items: [normal], nextSyncToken: 'cursor' },
        ),
    });
    const getReasons: string[] = [];
    expect(
      await syncGoogleInbound(
        store,
        getOnly,
        () => ID,
        (reason) => getReasons.push(reason),
      ),
    ).toBe('deferred');
    expect(getReasons).toEqual(['SHAPE_GET_SEMANTICS']);
    expect(await store.getGoogleCursor('dedicated-test')).toBeNull();
    unsupported = false;
    expect(await syncGoogleInbound(store, provider, () => ID)).toBe('synced');
    expect(await store.read(ID)).toMatchObject({
      title: 'Synthetic inbound timed',
      time: '10:00',
      endTime: '11:00',
    });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
