import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { FakeVersionedRemote } from '../../core/calendarSync/recovery.js';
import { createScheduleRoutes } from '../routes/schedule.js';
import { UnifiedScheduleStore } from './unifiedScheduleStore.js';
import { pullLinkedEvent } from './mockCalendarSync.js';

const ID = '01ARZ3NDEKTSV4RRFFQ69G5FAV';
const base = { title: 'base', date: '2026-12-01', notes: '' };

it('NOR-258 AC-22: mock pull commits event and sync metadata and rejects a concurrent API edit', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'mock-calendar-sync-'));
  try {
    const store = new UnifiedScheduleStore(root);
    await store.migrate();
    const app = createScheduleRoutes(store, { createId: () => ID });
    const send = (method: string, body: unknown) =>
      app.request(`/api/schedule/events${method === 'PUT' ? `/${ID}` : ''}`, {
        method,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
    expect((await send('POST', base)).status).toBe(201);
    const remote = new FakeVersionedRemote();
    const first = await remote.create('remote-1', base);
    await store.runExclusive((tx) =>
      tx.setSync(ID, { id: 'remote-1', etag: first, base: JSON.stringify(base) }),
    );
    const next = await remote.update('remote-1', { ...base, title: 'remote' }, first);
    expect(await pullLinkedEvent(store, remote, ID)).toBe('pulled');
    expect(await (await app.request(`/api/schedule/events/${ID}`)).json()).toMatchObject({
      title: 'remote',
    });
    expect(await new UnifiedScheduleStore(root).inspect(ID)).toMatchObject({
      pending: null,
      sync: { etag: next, base: JSON.stringify({ ...base, title: 'remote' }) },
    });
    await remote.update('remote-1', { ...base, title: 'remote later' }, next);
    const originalGet = remote.get.bind(remote);
    remote.get = async (id) => {
      const value = await originalGet(id);
      expect(
        (
          await send('PUT', {
            scope: 'all',
            occurrenceDate: base.date,
            event: { ...base, title: 'local during fetch' },
          })
        ).status,
      ).toBe(200);
      return value;
    };
    expect(await pullLinkedEvent(store, remote, ID)).toBe('stale');
    expect(await store.read(ID)).toMatchObject({ title: 'local during fetch' });
    expect((await store.inspect(ID))?.sync?.etag).toBe(next);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
