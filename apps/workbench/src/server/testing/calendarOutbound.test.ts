import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { GOOGLE_CALENDAR_SCOPE } from '../adapters/googleCalendarHttp.js';
import { UnifiedScheduleStore } from '../adapters/unifiedScheduleStore.js';
import { createCalendarTestRuntime } from './calendarRuntime.js';

const ID = '01ARZ3NDEKTSV4RRFFQ69G5FAV';
const proof = {
  calendarId: 'dedicated-test',
  primary: false,
  role: 'owner',
  appCreated: true,
  scope: GOOGLE_CALENDAR_SCOPE,
};
const input = { title: 'first', date: '2026-12-01', endDate: '2026-12-02' };

function fakeServer() {
  let current: Record<string, unknown> | null = null;
  let deletedValue: Record<string, unknown> | null = null;
  let onGet: (() => Promise<void>) | null = null;
  let version = 0;
  let lose: string | null = null;
  let reject: { method: string; status: number } | null = null;
  const calls: string[] = [];
  return {
    calls,
    loseNext(method: string) {
      lose = method;
    },
    rejectNext(method: string, status: number) {
      reject = { method, status };
    },
    stripMarker() {
      if (!current) throw new Error('missing remote');
      delete current.extendedProperties;
    },
    editRemote() {
      if (!current) throw new Error('missing remote');
      current = { ...current, summary: 'remote edit', etag: `"v${++version}"` };
    },
    restoreRemote() {
      if (!deletedValue) throw new Error('missing deleted remote');
      current = { ...deletedValue, summary: 'remote restored', etag: `"v${++version}"` };
    },
    onNextGet(callback: () => Promise<void>) {
      onGet = callback;
    },
    async fetch(_address: string, init?: RequestInit) {
      const method = init?.method ?? 'GET';
      calls.push(method);
      if (reject?.method === method) {
        const status = reject.status;
        reject = null;
        return new Response('', { status });
      }
      if (method === 'GET') {
        const captured = current ? structuredClone(current) : null;
        if (onGet) {
          const callback = onGet;
          onGet = null;
          await callback();
        }
        return captured ? Response.json(captured) : new Response('', { status: 404 });
      }
      const headers = new Headers(init?.headers);
      if (method !== 'POST' && (!current || headers.get('if-match') !== current.etag))
        return new Response('', { status: 412 });
      if (method === 'POST') {
        if (current) return new Response('', { status: 409 });
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        current = { ...body, etag: `"v${++version}"` };
      } else if (method === 'PATCH') {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        if (body.location === null) delete body.location;
        current = { ...current, ...body, etag: `"v${++version}"` };
      } else if (method === 'DELETE') {
        deletedValue = current;
        current = null;
      }
      if (lose === method) {
        lose = null;
        throw new Error('simulated response loss');
      }
      return current ? Response.json(current) : new Response(null, { status: 204 });
    },
  };
}

it('NOR-258 AC-22: a remote edit during resolution recheck prevents committing a stale choice', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'google-resolve-remote-race-'));
  try {
    const remote = fakeServer();
    const options = {
      root,
      calendarId: 'dedicated-test',
      verify: async () => proof,
      fetch: remote.fetch,
      createId: () => ID,
    };
    const runtime = await createCalendarTestRuntime(options);
    await runtime.app.request('/api/schedule/events', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(input),
    });
    expect(await runtime.send(ID)).toBe('sent');
    await runtime.app.request(`/api/schedule/events/${ID}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        scope: 'all',
        occurrenceDate: input.date,
        event: { ...input, title: 'local' },
      }),
    });
    remote.loseNext('PATCH');
    await expect(runtime.send(ID)).rejects.toThrow();
    const result = await runtime.reconcile(ID);
    if (result.kind !== 'conflict') throw new Error('missing conflict');
    remote.onNextGet(async () => {
      remote.editRemote();
    });
    expect(await runtime.resolve(result.conflictId, 'remote')).toBe('stale');
    expect(await new UnifiedScheduleStore(root).inspect(ID)).toMatchObject({
      pending: 'update',
      sync: { etag: '"v1"' },
    });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it('NOR-258 AC-22: missing ownership proof after lost update remains uncertain', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'google-resolve-owner-'));
  try {
    const remote = fakeServer();
    const options = {
      root,
      calendarId: 'dedicated-test',
      verify: async () => proof,
      fetch: remote.fetch,
      createId: () => ID,
    };
    const runtime = await createCalendarTestRuntime(options);
    await runtime.app.request('/api/schedule/events', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(input),
    });
    expect(await runtime.send(ID)).toBe('sent');
    await runtime.app.request(`/api/schedule/events/${ID}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        scope: 'all',
        occurrenceDate: input.date,
        event: { ...input, title: 'local' },
      }),
    });
    remote.loseNext('PATCH');
    await expect(runtime.send(ID)).rejects.toThrow();
    remote.stripMarker();
    expect(await runtime.reconcile(ID)).toEqual({ kind: 'uncertain' });
    remote.rejectNext('GET', 401);
    await expect(runtime.reconcile(ID)).rejects.toThrow();
    expect(await new UnifiedScheduleStore(root).inspect(ID)).toMatchObject({
      pending: 'update',
      sync: { etag: '"v1"' },
    });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it('NOR-258 AC-22: lost deletion stays uncertain on 404 and local choice preserves a tombstone', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'google-resolve-delete-'));
  try {
    const remote = fakeServer();
    const options = {
      root,
      calendarId: 'dedicated-test',
      verify: async () => proof,
      fetch: remote.fetch,
      createId: () => ID,
    };
    const runtime = await createCalendarTestRuntime(options);
    await runtime.app.request('/api/schedule/events', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(input),
    });
    expect(await runtime.send(ID)).toBe('sent');
    await runtime.app.request(`/api/schedule/events/${ID}?scope=all&date=${input.date}`, {
      method: 'DELETE',
    });
    remote.loseNext('DELETE');
    await expect(runtime.send(ID)).rejects.toThrow();
    expect(await runtime.reconcile(ID)).toEqual({ kind: 'uncertain' });
    expect(await new UnifiedScheduleStore(root).inspect(ID)).toMatchObject({
      deleted: true,
      pending: 'delete',
      sync: { etag: '"v1"' },
    });
    remote.restoreRemote();
    const result = await (await createCalendarTestRuntime(options)).reconcile(ID);
    if (result.kind !== 'conflict') throw new Error('missing conflict');
    expect(await runtime.resolve(result.conflictId, 'local')).toBe('resolved');
    expect(await new UnifiedScheduleStore(root).inspect(ID)).toMatchObject({
      deleted: true,
      pending: 'delete',
      lifecycle: null,
      remoteDeleted: false,
      sync: { etag: '"v2"' },
    });
    expect(await runtime.resolve(result.conflictId, 'local')).toBe('resolved');
    expect(await runtime.send(ID)).toBe('sent');
    expect(await new UnifiedScheduleStore(root).inspect(ID)).toMatchObject({
      deleted: true,
      pending: null,
      remoteDeleted: true,
    });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it('NOR-258 AC-22: API edit during resolution GET is never overwritten', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'google-resolve-during-'));
  try {
    const remote = fakeServer();
    const options = {
      root,
      calendarId: 'dedicated-test',
      verify: async () => proof,
      fetch: remote.fetch,
      createId: () => ID,
    };
    const runtime = await createCalendarTestRuntime(options);
    await runtime.app.request('/api/schedule/events', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(input),
    });
    expect(await runtime.send(ID)).toBe('sent');
    const edit = (title: string) =>
      runtime.app.request(`/api/schedule/events/${ID}`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          scope: 'all',
          occurrenceDate: input.date,
          event: { ...input, title },
        }),
      });
    await edit('first local');
    remote.loseNext('PATCH');
    await expect(runtime.send(ID)).rejects.toThrow();
    const result = await runtime.reconcile(ID);
    if (result.kind !== 'conflict') throw new Error('missing conflict');
    remote.onNextGet(async () => {
      expect((await edit('during resolution')).status).toBe(200);
    });
    expect(await runtime.resolve(result.conflictId, 'remote')).toBe('stale');
    expect(await new UnifiedScheduleStore(root).read(ID)).toMatchObject({
      title: 'during resolution',
    });
    expect(await new UnifiedScheduleStore(root).inspect(ID)).toMatchObject({
      pending: 'update',
      sync: { etag: '"v1"' },
    });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it('NOR-258 AC-22: lost update becomes a durable conflict and explicit remote choice atomically resolves it', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'google-resolve-update-'));
  try {
    const remote = fakeServer();
    const options = {
      root,
      calendarId: 'dedicated-test',
      verify: async () => proof,
      fetch: remote.fetch,
      createId: () => ID,
    };
    const runtime = await createCalendarTestRuntime(options);
    await runtime.app.request('/api/schedule/events', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(input),
    });
    expect(await runtime.send(ID)).toBe('sent');
    await runtime.app.request(`/api/schedule/events/${ID}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        scope: 'all',
        occurrenceDate: input.date,
        event: { ...input, title: 'local edit' },
      }),
    });
    remote.loseNext('PATCH');
    await expect(runtime.send(ID)).rejects.toThrow();
    expect(typeof runtime.reconcile).toBe('function');
    expect(typeof runtime.resolve).toBe('function');
    const result = await (await createCalendarTestRuntime(options)).reconcile(ID);
    expect(result.kind).toBe('conflict');
    if (result.kind !== 'conflict') throw new Error('missing conflict');
    expect(await new UnifiedScheduleStore(root).readConflict(result.conflictId)).toMatchObject({
      local: { title: 'local edit' },
      remote: { title: 'local edit' },
      resolution: null,
    });
    await expect(
      new UnifiedScheduleStore(root).runExclusive((tx) =>
        tx.resolveConflict(result.conflictId, 'remote'),
      ),
    ).rejects.toThrow();
    expect(await runtime.resolve(result.conflictId, 'remote')).toBe('resolved');
    expect(await new UnifiedScheduleStore(root).inspect(ID)).toMatchObject({
      deleted: false,
      pending: null,
      outbox: null,
      sync: { etag: '"v2"', base: JSON.stringify({ ...input, title: 'local edit', notes: '' }) },
    });
    expect(await (await runtime.app.request(`/api/schedule/events/${ID}`)).json()).toMatchObject({
      title: 'local edit',
    });
    expect(remote.calls.filter((method) => method === 'PATCH')).toHaveLength(1);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it('NOR-258 AC-22: local or remote changes after conflict capture prevent stale resolution', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'google-resolve-stale-'));
  try {
    const remote = fakeServer();
    const options = {
      root,
      calendarId: 'dedicated-test',
      verify: async () => proof,
      fetch: remote.fetch,
      createId: () => ID,
    };
    const runtime = await createCalendarTestRuntime(options);
    await runtime.app.request('/api/schedule/events', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(input),
    });
    expect(await runtime.send(ID)).toBe('sent');
    const edit = (title: string) =>
      runtime.app.request(`/api/schedule/events/${ID}`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          scope: 'all',
          occurrenceDate: input.date,
          event: { ...input, title },
        }),
      });
    await edit('local edit');
    remote.loseNext('PATCH');
    await expect(runtime.send(ID)).rejects.toThrow();
    const result = await runtime.reconcile(ID);
    if (result.kind !== 'conflict') throw new Error('missing conflict');
    await edit('newer local');
    expect(await runtime.resolve(result.conflictId, 'remote')).toBe('stale');
    expect(await new UnifiedScheduleStore(root).read(ID)).toMatchObject({ title: 'newer local' });
    remote.editRemote();
    expect(await runtime.resolve(result.conflictId, 'local')).toBe('stale');
    expect(await new UnifiedScheduleStore(root).inspect(ID)).toMatchObject({
      pending: 'update',
      sync: { etag: '"v1"' },
    });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it('NOR-258 AC-22: an HTTP 401 after verification leaves the modification pending', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'google-send-401-'));
  try {
    const remote = fakeServer();
    const options = {
      root,
      calendarId: 'dedicated-test',
      verify: async () => proof,
      fetch: remote.fetch,
      createId: () => ID,
    };
    const runtime = await createCalendarTestRuntime(options);
    await runtime.app.request('/api/schedule/events', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(input),
    });
    expect(await runtime.send(ID)).toBe('sent');
    await runtime.app.request(`/api/schedule/events/${ID}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        scope: 'all',
        occurrenceDate: input.date,
        event: { ...input, title: 'local' },
      }),
    });
    remote.rejectNext('GET', 401);
    await expect(runtime.send(ID)).rejects.toThrow();
    expect(await new UnifiedScheduleStore(root).inspect(ID)).toMatchObject({
      pending: 'update',
      sync: { etag: '"v1"' },
    });
    expect(remote.calls.filter((method) => method === 'PATCH')).toHaveLength(0);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it('NOR-258 AC-22: a pending request cannot resume against a different calendar', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'google-send-scope-'));
  try {
    const first = fakeServer();
    const options = {
      root,
      calendarId: 'dedicated-test',
      verify: async () => proof,
      fetch: first.fetch,
      createId: () => ID,
    };
    const runtime = await createCalendarTestRuntime(options);
    await runtime.app.request('/api/schedule/events', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(input),
    });
    first.loseNext('POST');
    await expect(runtime.send(ID)).rejects.toThrow();
    const second = fakeServer();
    const other = await createCalendarTestRuntime({
      ...options,
      calendarId: 'other-calendar',
      verify: async () => ({ ...proof, calendarId: 'other-calendar' }),
      fetch: second.fetch,
    });
    expect(await other.send(ID)).toBe('unsupported');
    expect(second.calls).toEqual([]);
    expect(await new UnifiedScheduleStore(root).inspect(ID)).toMatchObject({
      pending: 'create',
      sync: null,
    });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it('NOR-258 AC-22: runtime sends create, conditional edit and delete without changing the offline default', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'google-send-'));
  try {
    const remote = fakeServer();
    const options = {
      root,
      calendarId: 'dedicated-test',
      verify: async () => proof,
      fetch: remote.fetch,
      createId: () => ID,
    };
    const runtime = await createCalendarTestRuntime(options);
    expect(
      (
        await runtime.app.request('/api/schedule/events', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(input),
        })
      ).status,
    ).toBe(201);
    expect(remote.calls).toEqual([]);
    expect(typeof runtime.send).toBe('function');
    expect(await runtime.send(ID)).toBe('sent');
    expect(await runtime.send(ID)).toBe('unchanged');
    expect(
      (
        await runtime.app.request(`/api/schedule/events/${ID}`, {
          method: 'PUT',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            scope: 'all',
            occurrenceDate: input.date,
            event: { ...input, title: 'changed' },
          }),
        })
      ).status,
    ).toBe(200);
    expect(await runtime.send(ID)).toBe('sent');
    expect(
      (
        await runtime.app.request(`/api/schedule/events/${ID}?scope=all&date=${input.date}`, {
          method: 'DELETE',
        })
      ).status,
    ).toBe(204);
    expect(await runtime.send(ID)).toBe('sent');
    expect(await new UnifiedScheduleStore(root).inspect(ID)).toMatchObject({
      deleted: true,
      pending: null,
      remoteDeleted: true,
    });
    expect(remote.calls.filter((method) => method === 'POST')).toHaveLength(1);
    expect(remote.calls.filter((method) => method === 'PATCH')).toHaveLength(1);
    expect(remote.calls.filter((method) => method === 'DELETE')).toHaveLength(1);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it('NOR-258 AC-22: a 412 response keeps the local edit pending without assuming success', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'google-send-412-'));
  try {
    const remote = fakeServer();
    const options = {
      root,
      calendarId: 'dedicated-test',
      verify: async () => proof,
      fetch: remote.fetch,
      createId: () => ID,
    };
    const runtime = await createCalendarTestRuntime(options);
    await runtime.app.request('/api/schedule/events', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(input),
    });
    expect(await runtime.send(ID)).toBe('sent');
    await runtime.app.request(`/api/schedule/events/${ID}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        scope: 'all',
        occurrenceDate: input.date,
        event: { ...input, title: 'local' },
      }),
    });
    remote.rejectNext('PATCH', 412);
    expect(await runtime.send(ID)).toBe('conflict');
    expect(await new UnifiedScheduleStore(root).inspect(ID)).toMatchObject({
      pending: 'update',
      sync: { etag: '"v1"' },
    });
    expect(await (await createCalendarTestRuntime(options)).send(ID)).toBe('uncertain');
    expect(remote.calls.filter((method) => method === 'PATCH')).toHaveLength(1);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it('NOR-258 AC-22: lost insert with absent ownership marker remains a conflict', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'google-send-marker-'));
  try {
    const remote = fakeServer();
    const options = {
      root,
      calendarId: 'dedicated-test',
      verify: async () => proof,
      fetch: remote.fetch,
      createId: () => ID,
    };
    const runtime = await createCalendarTestRuntime(options);
    await runtime.app.request('/api/schedule/events', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(input),
    });
    remote.loseNext('POST');
    await expect(runtime.send(ID)).rejects.toThrow();
    remote.stripMarker();
    expect(await (await createCalendarTestRuntime(options)).send(ID)).toBe('conflict');
    expect(remote.calls.filter((method) => method === 'POST')).toHaveLength(1);
    expect(await new UnifiedScheduleStore(root).inspect(ID)).toMatchObject({
      pending: 'create',
      sync: null,
    });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it('NOR-258 AC-22: lost delete stays pending after restart and permission loss prevents requests', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'google-delete-loss-'));
  try {
    const remote = fakeServer();
    let allowed = true;
    const options = {
      root,
      calendarId: 'dedicated-test',
      verify: async () => (allowed ? proof : null),
      fetch: remote.fetch,
      createId: () => ID,
    };
    const runtime = await createCalendarTestRuntime(options);
    await runtime.app.request('/api/schedule/events', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(input),
    });
    allowed = false;
    await expect(runtime.send(ID)).rejects.toThrow();
    expect(remote.calls).toEqual([]);
    expect(await new UnifiedScheduleStore(root).inspect(ID)).toMatchObject({ pending: null });
    allowed = true;
    expect(await runtime.send(ID)).toBe('sent');
    await runtime.app.request(`/api/schedule/events/${ID}?scope=all&date=${input.date}`, {
      method: 'DELETE',
    });
    remote.loseNext('DELETE');
    await expect(runtime.send(ID)).rejects.toThrow();
    expect(await (await createCalendarTestRuntime(options)).send(ID)).toBe('uncertain');
    expect(remote.calls.filter((method) => method === 'DELETE')).toHaveLength(1);
    expect(await new UnifiedScheduleStore(root).inspect(ID)).toMatchObject({
      deleted: true,
      pending: 'delete',
      remoteDeleted: false,
    });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it('NOR-258 AC-22: an older etag prevents a runtime update without overwriting the remote', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'google-send-conflict-'));
  try {
    const remote = fakeServer();
    const options = {
      root,
      calendarId: 'dedicated-test',
      verify: async () => proof,
      fetch: remote.fetch,
      createId: () => ID,
    };
    const runtime = await createCalendarTestRuntime(options);
    await runtime.app.request('/api/schedule/events', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(input),
    });
    expect(await runtime.send(ID)).toBe('sent');
    await runtime.app.request(`/api/schedule/events/${ID}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        scope: 'all',
        occurrenceDate: input.date,
        event: { ...input, title: 'local' },
      }),
    });
    remote.editRemote();
    expect(await runtime.send(ID)).toBe('conflict');
    expect(remote.calls.filter((method) => method === 'PATCH')).toHaveLength(0);
    expect(await new UnifiedScheduleStore(root).inspect(ID)).toMatchObject({
      pending: 'update',
      sync: { etag: '"v1"' },
    });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it('NOR-258 AC-22: lost create response recovers by marker while lost update remains pending after restart', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'google-send-loss-'));
  try {
    const remote = fakeServer();
    const options = {
      root,
      calendarId: 'dedicated-test',
      verify: async () => proof,
      fetch: remote.fetch,
      createId: () => ID,
    };
    const runtime = await createCalendarTestRuntime(options);
    await runtime.app.request('/api/schedule/events', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(input),
    });
    remote.loseNext('POST');
    await expect(runtime.send(ID)).rejects.toThrow();
    await runtime.app.request(`/api/schedule/events/${ID}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        scope: 'all',
        occurrenceDate: input.date,
        event: { ...input, title: 'intermediate' },
      }),
    });
    const restarted = await createCalendarTestRuntime(options);
    expect(await restarted.send(ID)).toBe('sent');
    expect(await new UnifiedScheduleStore(root).inspect(ID)).toMatchObject({ pending: 'update' });
    expect(remote.calls.filter((method) => method === 'POST')).toHaveLength(1);
    await restarted.app.request(`/api/schedule/events/${ID}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        scope: 'all',
        occurrenceDate: input.date,
        event: { ...input, title: 'changed' },
      }),
    });
    remote.loseNext('PATCH');
    await expect(restarted.send(ID)).rejects.toThrow();
    expect(await (await createCalendarTestRuntime(options)).send(ID)).toBe('uncertain');
    expect(remote.calls.filter((method) => method === 'PATCH')).toHaveLength(1);
    expect(await new UnifiedScheduleStore(root).inspect(ID)).toMatchObject({
      pending: 'update',
      sync: { etag: '"v1"' },
    });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
