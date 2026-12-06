import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { GoogleCalendarHttp } from './googleCalendarHttp.js';
import { syncGoogleInbound } from './googleCalendarInbound.js';
import { reconcileGoogleEvent, resolveGoogleEvent } from './googleCalendarReconcile.js';
import { UnifiedScheduleStore } from './unifiedScheduleStore.js';

const ID = '01ARZ3NDEKTSV4RRFFQ69G5FAV';
const original = {
  id: 'remote-one',
  etag: '"v1"',
  summary: 'base',
  start: { date: '2026-12-01' },
  end: { date: '2026-12-02' },
};

it.each(
  (
    [
      'update-local',
      'update-remote',
      'delete-local',
      'delete-remote',
      'reappearance-local',
      'reappearance-remote',
    ] as const
  ).flatMap((scenario) => (['local', 'remote'] as const).map((choice) => ({ scenario, choice }))),
)(
  'NOR-258 AC-22: $scenario supersedes old evidence and resolves fresh conflict with $choice after restart',
  async ({ scenario, choice }) => {
    const root = await mkdtemp(path.join(tmpdir(), 'google-supersede-'));
    try {
      const store = new UnifiedScheduleStore(root);
      await store.migrate();
      let remote = { ...original, etag: '"v2"', summary: 'remote first' };
      let mode: 'initial' | 'missing' | 'live' = 'initial';
      const fetch = async (address: string) => {
        const url = new URL(address);
        if (url.pathname.endsWith('/remote-one'))
          return mode === 'missing'
            ? new Response('', { status: 404 })
            : Response.json(mode === 'initial' ? original : remote);
        if (mode === 'missing' && url.searchParams.has('syncToken'))
          return new Response('', { status: 410 });
        return Response.json(
          mode === 'initial'
            ? { items: [original], nextSyncToken: 'first' }
            : { items: [], nextSyncToken: 'second' },
        );
      };
      const provider = new GoogleCalendarHttp({
        calendarId: 'dedicated-test',
        accessToken: async () => 'synthetic',
        timeZone: 'UTC',
        fetch,
      });
      expect(await syncGoogleInbound(store, provider, () => ID)).toBe('synced');
      if (scenario.startsWith('reappearance')) {
        mode = 'missing';
        expect(await syncGoogleInbound(store, provider, () => 'invalid')).toBe('synced');
      }
      mode = 'live';
      await store.runExclusive(async (tx) => {
        const local = await tx.read(ID);
        const entry = await tx.inspect(ID);
        if (!local || !entry?.sync) throw new Error('bad fixture');
        if (scenario.startsWith('delete')) await tx.remove(ID);
        else await tx.write({ ...local, title: 'local first' });
        await tx.setPending(ID, scenario.startsWith('delete') ? 'delete' : 'update');
        if (scenario.startsWith('update'))
          await tx.setOutbox(ID, {
            key: '11111111-1111-4111-8111-111111111111',
            revision: entry.revision,
            remoteId: entry.sync.id,
            etag: entry.sync.etag,
            base: entry.sync.base,
            value: entry.sync.base,
            transport: 'google',
            attempted: true,
            calendarId: 'dedicated-test',
          });
        if (scenario.startsWith('delete'))
          await tx.setLifecycle(ID, {
            kind: 'delete',
            key: '11111111-1111-4111-8111-111111111111',
            revision: entry.revision + 1,
            remoteId: entry.sync.id,
            etag: entry.sync.etag,
            base: entry.sync.base,
            transport: 'google',
            attempted: true,
            calendarId: 'dedicated-test',
          });
      });
      const old = await reconcileGoogleEvent(store, provider, ID);
      expect(old.kind).toBe('conflict');
      if (old.kind !== 'conflict') throw new Error('missing old conflict');
      if (scenario.endsWith('remote'))
        remote = { ...remote, etag: '"v3"', summary: 'remote later' };
      else
        await store.runExclusive(async (tx) => {
          if (scenario.startsWith('delete')) {
            const entry = await tx.inspect(ID);
            if (!entry) throw new Error('bad fixture');
            await tx.applyRemoteOrRecord('revision-change', ID, 0, null);
            await tx.resolveConflict('revision-change', 'local');
          } else {
            const local = await tx.read(ID);
            if (!local) throw new Error('bad fixture');
            await tx.write({ ...local, title: 'local later' });
          }
        });
      expect(
        await resolveGoogleEvent(
          new UnifiedScheduleStore(root),
          provider,
          old.conflictId,
          'remote',
        ),
      ).toBe('stale');
      const fresh = await reconcileGoogleEvent(new UnifiedScheduleStore(root), provider, ID);
      expect(fresh.kind).toBe('conflict');
      if (fresh.kind !== 'conflict') throw new Error('missing fresh conflict');
      expect(fresh.conflictId).not.toBe(old.conflictId);
      expect(await reconcileGoogleEvent(new UnifiedScheduleStore(root), provider, ID)).toEqual(
        fresh,
      );
      const preserved = await new UnifiedScheduleStore(root).inspect(ID);
      expect(preserved?.pending).toBe(scenario.startsWith('delete') ? 'delete' : 'update');
      if (scenario.startsWith('update'))
        expect(preserved?.outbox?.key).toBe('11111111-1111-4111-8111-111111111111');
      if (scenario.startsWith('delete'))
        expect(preserved?.lifecycle?.key).toBe('11111111-1111-4111-8111-111111111111');
      const historical = await new UnifiedScheduleStore(root).readConflict(old.conflictId);
      expect(historical?.remote?.title).toBe('remote first');
      expect((await new UnifiedScheduleStore(root).readConflict(old.conflictId))?.resolution).toBe(
        'superseded',
      );
      expect(
        await resolveGoogleEvent(
          new UnifiedScheduleStore(root),
          provider,
          old.conflictId,
          'remote',
        ),
      ).toBe('stale');
      expect(
        await resolveGoogleEvent(new UnifiedScheduleStore(root), provider, old.conflictId, 'local'),
      ).toBe('stale');
      expect(
        await resolveGoogleEvent(
          new UnifiedScheduleStore(root),
          provider,
          fresh.conflictId,
          choice,
        ),
      ).toBe('resolved');
      const after = new UnifiedScheduleStore(root);
      expect((await after.readConflict(old.conflictId))?.resolution).toBe('superseded');
      expect((await after.readConflict(fresh.conflictId))?.resolution).toBe(choice);
      const resolved = await after.inspect(ID);
      expect(resolved?.pending).toBe(
        choice === 'remote' ? null : scenario.startsWith('delete') ? 'delete' : 'update',
      );
      if (choice === 'local' && !scenario.startsWith('delete'))
        expect((await after.read(ID))?.title).toBe(
          scenario.endsWith('local') ? 'local later' : 'local first',
        );
      if (choice === 'local' && scenario.startsWith('delete'))
        expect(await after.read(ID)).toBeNull();
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  },
);
