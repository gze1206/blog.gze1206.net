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
  let version = 0;
  let lose: string | null = null;
  const calls: string[] = [];
  return {
    calls,
    loseNext(method: string) {
      lose = method;
    },
    async fetch(_address: string, init?: RequestInit) {
      const method = init?.method ?? 'GET';
      calls.push(method);
      if (method === 'GET')
        return current ? Response.json(current) : new Response('', { status: 404 });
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
      } else if (method === 'DELETE') current = null;
      if (lose === method) {
        lose = null;
        throw new Error('simulated response loss');
      }
      return current ? Response.json(current) : new Response(null, { status: 204 });
    },
  };
}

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
    const restarted = await createCalendarTestRuntime(options);
    expect(await restarted.send(ID)).toBe('sent');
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
