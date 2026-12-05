import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { validateEventInput } from '../../core/schedule/event.js';
import { createScheduleRoutes } from '../routes/schedule.js';
import { UnifiedScheduleStore } from './unifiedScheduleStore.js';
import { applyMockInbound, type MockInboundEvidence } from './mockCalendarInbound.js';

const ID = '01ARZ3NDEKTSV4RRFFQ69G5FAV';
const ID2 = '01ARZ3NDEKTSV4RRFFQ69G5FAW';
const input = validateEventInput({ title: 'direct remote', date: '2026-12-01' });

it('NOR-258 AC-22: direct remote creation and confirmed deletion are idempotent after restart', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'inbound-calendar-'));
  try {
    const store = new UnifiedScheduleStore(root);
    await store.migrate();
    let current: MockInboundEvidence = {
      kind: 'event',
      id: 'direct-remote-id',
      version: 1,
      etag: 'v1',
      event: input,
    };
    const source = { calendarId: 'dedicated-test', read: async () => current };
    expect(typeof applyMockInbound).toBe('function');
    expect(await applyMockInbound(store, source, current, () => ID)).toBe('created');
    const app = createScheduleRoutes(store, { createId: () => ID2 });
    expect(await (await app.request(`/api/schedule/events/${ID}`)).json()).toMatchObject({
      title: 'direct remote',
    });
    expect(await applyMockInbound(new UnifiedScheduleStore(root), source, current, () => ID2)).toBe(
      'unchanged',
    );
    expect((await store.list()).events).toHaveLength(1);
    const created = current;
    current = { kind: 'deleted', id: 'direct-remote-id', version: 2 };
    expect(await applyMockInbound(store, source, current, () => ID2)).toBe('deleted');
    expect((await app.request(`/api/schedule/events/${ID}`)).status).toBe(404);
    expect(await new UnifiedScheduleStore(root).inspect(ID)).toMatchObject({
      deleted: true,
      remoteDeleted: true,
    });
    expect(await applyMockInbound(new UnifiedScheduleStore(root), source, current, () => ID2)).toBe(
      'unchanged',
    );
    expect(await applyMockInbound(store, source, created, () => ID2)).toBe('stale');
    expect((await store.list()).events).toHaveLength(0);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it('NOR-258 AC-22: remote deletion never overwrites a local edit made during evidence collection', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'inbound-calendar-race-'));
  try {
    const store = new UnifiedScheduleStore(root);
    await store.migrate();
    const created: MockInboundEvidence = {
      kind: 'event',
      id: 'remote-direct',
      version: 1,
      etag: 'v1',
      event: input,
    };
    let current: MockInboundEvidence = created;
    const source = { calendarId: 'dedicated-test', read: async () => current };
    expect(await applyMockInbound(store, source, created, () => ID)).toBe('created');
    current = { kind: 'deleted', id: 'remote-direct', version: 2 };
    const app = createScheduleRoutes(store, { createId: () => ID2 });
    const racingSource = {
      calendarId: source.calendarId,
      read: async () => {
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
        return current;
      },
    };
    expect(await applyMockInbound(store, racingSource, current, () => ID2)).toBe('conflict');
    expect(await store.read(ID)).toMatchObject({ title: 'local edit' });
    expect(await new UnifiedScheduleStore(root).inspect(ID)).toMatchObject({
      deleted: false,
      sync: { id: 'remote-direct', etag: 'v1' },
    });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
