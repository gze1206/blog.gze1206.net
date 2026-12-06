import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { FakeVersionedRemote } from '../../core/calendarSync/recovery.js';
import { createScheduleRoutes } from '../routes/schedule.js';
import { UnifiedScheduleStore } from './unifiedScheduleStore.js';
import {
  pullLinkedEvent,
  pushLinkedEvent,
  createRemoteEvent,
  deleteRemoteEvent,
} from './mockCalendarSync.js';
import { stableRemoteId } from '../../core/calendarSync/model.js';

const ID = '01ARZ3NDEKTSV4RRFFQ69G5FAV';
const base = { title: 'base', date: '2026-12-01', notes: '' };

it('NOR-258 AC-22: a remote recreation after an uncertain deletion is not discarded', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'mock-calendar-recreate-'));
  try {
    const store = new UnifiedScheduleStore(root);
    await store.migrate();
    const app = createScheduleRoutes(store, { createId: () => ID });
    expect(
      (
        await app.request('/api/schedule/events', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(base),
        })
      ).status,
    ).toBe(201);
    const remote = new FakeVersionedRemote();
    expect(await createRemoteEvent(store, remote, ID)).toBe('created');
    expect(
      (
        await app.request(`/api/schedule/events/${ID}?scope=all&date=${base.date}`, {
          method: 'DELETE',
        })
      ).status,
    ).toBe(204);
    remote.loseResponse = true;
    await expect(deleteRemoteEvent(store, remote, ID)).rejects.toThrow('lost response');
    await remote.create(stableRemoteId(ID), { ...base, title: 'recreated' });
    expect(await deleteRemoteEvent(new UnifiedScheduleStore(root), remote, ID)).toBe('conflict');
    expect(remote.events.get(stableRemoteId(ID))).toMatchObject({ value: { title: 'recreated' } });
    expect(await store.inspect(ID)).toMatchObject({ deleted: true, pending: 'delete' });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it('NOR-258 AC-22: existing remote ID and newer remote version are not overwritten', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'mock-calendar-collision-'));
  try {
    const store = new UnifiedScheduleStore(root);
    await store.migrate();
    const app = createScheduleRoutes(store, { createId: () => ID });
    expect(
      (
        await app.request('/api/schedule/events', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(base),
        })
      ).status,
    ).toBe(201);
    const remote = new FakeVersionedRemote();
    const remoteId = stableRemoteId(ID);
    await remote.create(remoteId, { ...base, title: 'other' });
    expect(await createRemoteEvent(store, remote, ID)).toBe('conflict');
    expect(await createRemoteEvent(new UnifiedScheduleStore(root), remote, ID)).toBe('conflict');
    expect(remote.events.get(remoteId)).toMatchObject({ etag: '1', value: { title: 'other' } });
    expect(await store.read(ID)).toMatchObject({ title: 'base' });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it('NOR-258 AC-22: deletion does not remove an independently edited remote event', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'mock-calendar-delete-conflict-'));
  try {
    const store = new UnifiedScheduleStore(root);
    await store.migrate();
    const app = createScheduleRoutes(store, { createId: () => ID });
    expect(
      (
        await app.request('/api/schedule/events', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(base),
        })
      ).status,
    ).toBe(201);
    const remote = new FakeVersionedRemote();
    expect(await createRemoteEvent(store, remote, ID)).toBe('created');
    const remoteId = stableRemoteId(ID);
    await remote.update(remoteId, { ...base, title: 'other' }, '1');
    expect(
      (
        await app.request(`/api/schedule/events/${ID}?scope=all&date=${base.date}`, {
          method: 'DELETE',
        })
      ).status,
    ).toBe(204);
    expect(await deleteRemoteEvent(store, remote, ID)).toBe('conflict');
    expect(remote.events.get(remoteId)).toMatchObject({ etag: '2', value: { title: 'other' } });
    expect(await store.inspect(ID)).toMatchObject({ deleted: true, pending: 'delete' });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it('NOR-258 AC-22: local deletion while creation is uncertain becomes a pending remote delete', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'mock-calendar-create-delete-'));
  try {
    const store = new UnifiedScheduleStore(root);
    await store.migrate();
    const app = createScheduleRoutes(store, { createId: () => ID });
    expect(
      (
        await app.request('/api/schedule/events', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(base),
        })
      ).status,
    ).toBe(201);
    const remote = new FakeVersionedRemote();
    remote.loseResponse = true;
    await expect(createRemoteEvent(store, remote, ID)).rejects.toThrow('lost response');
    expect(
      (
        await app.request(`/api/schedule/events/${ID}?scope=all&date=${base.date}`, {
          method: 'DELETE',
        })
      ).status,
    ).toBe(204);
    expect(await createRemoteEvent(new UnifiedScheduleStore(root), remote, ID)).toBe('created');
    expect(await store.inspect(ID)).toMatchObject({ deleted: true, pending: 'delete' });
    expect(await deleteRemoteEvent(store, remote, ID)).toBe('deleted');
    expect(remote.events.size).toBe(0);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it('NOR-258 AC-22: mock create and delete propagate normally through the schedule API', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'mock-calendar-normal-'));
  try {
    const store = new UnifiedScheduleStore(root);
    await store.migrate();
    const app = createScheduleRoutes(store, { createId: () => ID });
    expect(
      (
        await app.request('/api/schedule/events', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(base),
        })
      ).status,
    ).toBe(201);
    const remote = new FakeVersionedRemote();
    expect(typeof createRemoteEvent).toBe('function');
    expect(typeof deleteRemoteEvent).toBe('function');
    expect(await createRemoteEvent(store, remote, ID)).toBe('created');
    expect(remote.events.get(stableRemoteId(ID))).toMatchObject({ value: base });
    expect(
      (
        await app.request(`/api/schedule/events/${ID}?scope=all&date=${base.date}`, {
          method: 'DELETE',
        })
      ).status,
    ).toBe(204);
    expect(await deleteRemoteEvent(store, remote, ID)).toBe('deleted');
    expect(remote.events.size).toBe(0);
    expect(await store.inspect(ID)).toMatchObject({ deleted: true, pending: null });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it('NOR-258 AC-22: mock create and delete recover lost responses with stable identity and tombstones', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'mock-calendar-lifecycle-'));
  try {
    const store = new UnifiedScheduleStore(root);
    await store.migrate();
    const app = createScheduleRoutes(store, { createId: () => ID });
    const json = { 'content-type': 'application/json' };
    expect(
      (
        await app.request('/api/schedule/events', {
          method: 'POST',
          headers: json,
          body: JSON.stringify(base),
        })
      ).status,
    ).toBe(201);
    const remote = new FakeVersionedRemote();
    expect(typeof createRemoteEvent).toBe('function');
    expect(typeof deleteRemoteEvent).toBe('function');
    remote.loseResponse = true;
    await expect(createRemoteEvent(store, remote, ID)).rejects.toThrow('lost response');
    expect(remote.events.size).toBe(1);
    expect(remote.events.get(stableRemoteId(ID))).toMatchObject({ value: base, etag: '1' });
    expect(
      (
        await app.request(`/api/schedule/events/${ID}`, {
          method: 'PUT',
          headers: json,
          body: JSON.stringify({
            scope: 'all',
            occurrenceDate: base.date,
            event: { ...base, title: 'local edit' },
          }),
        })
      ).status,
    ).toBe(200);
    const restarted = new UnifiedScheduleStore(root);
    expect(await createRemoteEvent(restarted, remote, ID)).toBe('created');
    expect(await restarted.read(ID)).toMatchObject({ title: 'local edit' });
    expect(await restarted.inspect(ID)).toMatchObject({
      pending: 'update',
      sync: { id: stableRemoteId(ID), etag: '1', base: JSON.stringify(base) },
    });
    expect(remote.events.size).toBe(1);
    expect(await pushLinkedEvent(restarted, remote, ID)).toBe('pushed');
    expect(
      (
        await app.request(`/api/schedule/events/${ID}?scope=all&date=${base.date}`, {
          method: 'DELETE',
        })
      ).status,
    ).toBe(204);
    remote.loseResponse = true;
    await expect(deleteRemoteEvent(restarted, remote, ID)).rejects.toThrow('lost response');
    expect(await restarted.inspect(ID)).toMatchObject({ deleted: true, pending: 'delete' });
    expect(remote.events.size).toBe(0);
    expect(await deleteRemoteEvent(new UnifiedScheduleStore(root), remote, ID)).toBe('deleted');
    expect(await restarted.inspect(ID)).toMatchObject({ deleted: true, pending: null });
    expect(await deleteRemoteEvent(restarted, remote, ID)).toBe('unchanged');
    expect(remote.events.size).toBe(0);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it('NOR-258 AC-22: a lost mock update response survives restart and a later API edit', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'mock-calendar-push-'));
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
    const edit = (title: string) =>
      send('PUT', { scope: 'all', occurrenceDate: base.date, event: { ...base, title } });
    expect((await edit('first edit')).status).toBe(200);
    expect(typeof pushLinkedEvent).toBe('function');
    const update = remote.update.bind(remote);
    remote.update = async (remoteId, value, etag, key) => {
      expect(await new UnifiedScheduleStore(root).inspect(ID)).toMatchObject({
        pending: 'update',
        outbox: { key, remoteId, etag, value: JSON.stringify(value) },
      });
      return update(remoteId, value, etag, key);
    };
    remote.loseResponse = true;
    await expect(pushLinkedEvent(store, remote, ID)).rejects.toThrow('lost response');
    expect(await store.inspect(ID)).toMatchObject({ pending: 'update', sync: { etag: first } });
    expect(remote.events.get('remote-1')).toMatchObject({
      value: { title: 'first edit' },
      etag: '2',
    });
    expect((await edit('later edit')).status).toBe(200);
    const restarted = new UnifiedScheduleStore(root);
    expect(await pushLinkedEvent(restarted, remote, ID)).toBe('pushed');
    expect(remote.events.get('remote-1')).toMatchObject({
      value: { title: 'first edit' },
      etag: '2',
    });
    expect(await restarted.read(ID)).toMatchObject({ title: 'later edit' });
    expect(await restarted.inspect(ID)).toMatchObject({
      pending: 'update',
      sync: { etag: '2', base: JSON.stringify({ ...base, title: 'first edit' }) },
    });
    expect(await pushLinkedEvent(new UnifiedScheduleStore(root), remote, ID)).toBe('pushed');
    expect(remote.events.get('remote-1')).toMatchObject({
      value: { title: 'later edit' },
      etag: '3',
    });
    expect(await restarted.inspect(ID)).toMatchObject({
      pending: null,
      sync: { etag: '3', base: JSON.stringify({ ...base, title: 'later edit' }) },
    });
    expect(await pushLinkedEvent(restarted, remote, ID)).toBe('unchanged');
    expect(remote.events.get('remote-1')?.etag).toBe('3');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it('NOR-258 AC-22: a newer remote edit after a lost reply is preserved and remains unresolved', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'mock-calendar-stale-'));
  try {
    const store = new UnifiedScheduleStore(root);
    await store.migrate();
    const app = createScheduleRoutes(store, { createId: () => ID });
    expect(
      (
        await app.request('/api/schedule/events', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(base),
        })
      ).status,
    ).toBe(201);
    const remote = new FakeVersionedRemote();
    const first = await remote.create('remote-1', base);
    await store.runExclusive((tx) =>
      tx.setSync(ID, { id: 'remote-1', etag: first, base: JSON.stringify(base) }),
    );
    expect(
      (
        await app.request(`/api/schedule/events/${ID}`, {
          method: 'PUT',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            scope: 'all',
            occurrenceDate: base.date,
            event: { ...base, title: 'local' },
          }),
        })
      ).status,
    ).toBe(200);
    remote.loseResponse = true;
    await expect(pushLinkedEvent(store, remote, ID)).rejects.toThrow('lost response');
    await remote.update('remote-1', { ...base, title: 'other remote edit' }, '2');
    expect(await pushLinkedEvent(new UnifiedScheduleStore(root), remote, ID)).toBe('conflict');
    expect(remote.events.get('remote-1')).toMatchObject({
      value: { title: 'other remote edit' },
      etag: '3',
    });
    expect(await store.read(ID)).toMatchObject({ title: 'local' });
    expect(await store.inspect(ID)).toMatchObject({
      pending: 'update',
      sync: { etag: first },
      outbox: { etag: first },
    });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it('NOR-258 AC-22: an unconfirmed response never advances the durable common base', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'mock-calendar-unconfirmed-'));
  try {
    const store = new UnifiedScheduleStore(root);
    await store.migrate();
    const app = createScheduleRoutes(store, { createId: () => ID });
    expect(
      (
        await app.request('/api/schedule/events', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(base),
        })
      ).status,
    ).toBe(201);
    const remote = new FakeVersionedRemote();
    const first = await remote.create('remote-1', base);
    await store.runExclusive((tx) =>
      tx.setSync(ID, { id: 'remote-1', etag: first, base: JSON.stringify(base) }),
    );
    expect(
      (
        await app.request(`/api/schedule/events/${ID}`, {
          method: 'PUT',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            scope: 'all',
            occurrenceDate: base.date,
            event: { ...base, title: 'local' },
          }),
        })
      ).status,
    ).toBe(200);
    remote.hasReceipt = async () => false;
    expect(await pushLinkedEvent(store, remote, ID)).toBe('uncertain');
    expect(await store.inspect(ID)).toMatchObject({
      pending: 'update',
      sync: { etag: first, base: JSON.stringify(base) },
      outbox: { etag: first },
    });
    expect(await pushLinkedEvent(new UnifiedScheduleStore(root), remote, ID)).toBe('conflict');
    expect(remote.events.get('remote-1')?.etag).toBe('2');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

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
