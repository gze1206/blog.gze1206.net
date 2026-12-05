import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, it, vi } from 'vitest';
import { createApp } from '../app.js';
import { ServerFileStore } from '../adapters/fileStore.js';
import { ServerScheduleStore } from '../adapters/scheduleStore.js';
import { GOOGLE_CALENDAR_SCOPE } from '../adapters/googleCalendarHttp.js';
import { createCalendarTestRuntime } from './calendarRuntime.js';

const ID = '01ARZ3NDEKTSV4RRFFQ69G5FAV';
const evidence = {
  calendarId: 'dedicated-test',
  primary: false,
  role: 'owner',
  appCreated: true,
  scope: GOOGLE_CALENDAR_SCOPE,
};

it('NOR-258 AC-22: injected fake proof HTTP rejects wrong target and revoked permission before event HTTP', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'calendar-proof-http-'));
  try {
    let proof: typeof evidence | null = { ...evidence, calendarId: 'wrong-target' };
    const calls: string[] = [];
    const fetch = async (address: string) => {
      calls.push(address);
      if (address === 'https://synthetic.invalid/proof')
        return proof ? Response.json(proof) : new Response('', { status: 403 });
      return Response.json({ items: [], nextSyncToken: 'synthetic-cursor' });
    };
    const verify = async () => {
      const response = await fetch('https://synthetic.invalid/proof');
      return response.ok ? ((await response.json()) as typeof evidence) : null;
    };
    const options = { root, calendarId: 'dedicated-test', verify, fetch, createId: () => ID };
    await expect(createCalendarTestRuntime(options)).rejects.toThrow();
    expect(calls).toEqual(['https://synthetic.invalid/proof']);
    await expect(readFile(path.join(root, 'schedule', 'state-v2.json'))).rejects.toThrow();
    proof = evidence;
    const runtime = await createCalendarTestRuntime(options);
    proof = null;
    const before = await readFile(path.join(root, 'schedule', 'state-v2.json'), 'utf8');
    await expect(runtime.sync()).rejects.toThrow();
    expect(calls.every((value) => value === 'https://synthetic.invalid/proof')).toBe(true);
    expect(await readFile(path.join(root, 'schedule', 'state-v2.json'), 'utf8')).toBe(before);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it('NOR-258 AC-22: restarted test server receives edit and only confirmed cancellation', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'calendar-runtime-restart-'));
  try {
    const raw = (title: string, etag: string) => ({
      id: 'direct-event',
      etag,
      summary: title,
      start: { date: '2026-12-01' },
      end: { date: '2026-12-02' },
    });
    let phase: 'create' | 'edit' | 'missing' | 'cancelled' = 'create';
    const fetch = vi.fn(async (address: string) => {
      const url = new URL(address);
      const isGet = url.pathname.endsWith('/direct-event');
      if (isGet && phase === 'missing') return new Response('', { status: 404 });
      const value =
        phase === 'missing' || phase === 'cancelled'
          ? { id: 'direct-event', status: 'cancelled' }
          : raw(phase === 'edit' ? 'changed' : 'first', phase === 'edit' ? '"v2"' : '"v1"');
      return isGet
        ? Response.json(value)
        : Response.json({ items: [value], nextSyncToken: `cursor-${phase}` });
    });
    const options = {
      root,
      calendarId: 'dedicated-test',
      verify: async () => evidence,
      fetch,
      createId: () => ID,
    };
    const first = await createCalendarTestRuntime(options);
    expect(await first.sync()).toBe('synced');
    const restarted = await createCalendarTestRuntime(options);
    phase = 'edit';
    expect(await restarted.sync()).toBe('synced');
    expect(await (await restarted.app.request(`/api/schedule/events/${ID}`)).json()).toMatchObject({
      title: 'changed',
    });
    const before = await readFile(path.join(root, 'schedule', 'state-v2.json'), 'utf8');
    phase = 'missing';
    expect(await restarted.sync()).toBe('deferred');
    expect(await readFile(path.join(root, 'schedule', 'state-v2.json'), 'utf8')).toBe(before);
    expect((await restarted.app.request(`/api/schedule/events/${ID}`)).status).toBe(200);
    phase = 'cancelled';
    expect(await restarted.sync()).toBe('synced');
    expect((await restarted.app.request(`/api/schedule/events/${ID}`)).status).toBe(404);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it('NOR-258 AC-22: default server schedule stays offline', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'calendar-offline-'));
  const fetch = vi.spyOn(globalThis, 'fetch');
  try {
    const app = createApp(
      new ServerFileStore(root),
      undefined,
      { clock: () => new Date(), createId: () => ID },
      undefined,
      undefined,
      undefined,
      new ServerScheduleStore(root),
    );
    expect(
      (
        await app.request('/api/schedule/events', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ title: 'offline', date: '2026-12-01' }),
        })
      ).status,
    ).toBe(201);
    expect(fetch).not.toHaveBeenCalled();
  } finally {
    fetch.mockRestore();
    await rm(root, { recursive: true, force: true });
  }
});

it('NOR-258 AC-22: test runtime rejects mismatched or absent provider proof before migration or HTTP', async () => {
  for (const proof of [
    null,
    { ...evidence, calendarId: 'other' },
    { ...evidence, primary: true },
    { ...evidence, role: 'writer' },
    { ...evidence, appCreated: false },
    { ...evidence, scope: 'wider-scope' },
  ]) {
    const root = await mkdtemp(path.join(tmpdir(), 'calendar-denied-'));
    try {
      const fetch = vi.fn(async () => Response.json({}));
      await expect(
        createCalendarTestRuntime({
          root,
          calendarId: 'dedicated-test',
          verify: async () => proof,
          fetch,
          createId: () => ID,
        }),
      ).rejects.toThrow();
      await expect(readFile(path.join(root, 'schedule', 'state-v2.json'))).rejects.toThrow();
      expect(fetch).not.toHaveBeenCalled();
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }
});

it('NOR-258 AC-22: a verifier failure does not migrate or contact the event endpoint', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'calendar-proof-failure-'));
  try {
    const fetch = vi.fn(async () => Response.json({}));
    await expect(
      createCalendarTestRuntime({
        root,
        calendarId: 'dedicated-test',
        verify: async () => {
          throw new Error('verification unavailable');
        },
        fetch,
        createId: () => ID,
      }),
    ).rejects.toThrow();
    await expect(readFile(path.join(root, 'schedule', 'state-v2.json'))).rejects.toThrow();
    expect(fetch).not.toHaveBeenCalled();
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it('NOR-258 AC-22: verified test runtime imports all-day data and stops after permission loss', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'calendar-runtime-'));
  try {
    const event = {
      id: 'direct-event',
      etag: '"v1"',
      summary: 'remote',
      start: { date: '2026-12-01' },
      end: { date: '2026-12-03' },
    };
    const fetch = vi.fn(async (address: string) =>
      new URL(address).pathname.endsWith('/direct-event')
        ? Response.json(event)
        : Response.json({ items: [event], nextSyncToken: 'cursor-1' }),
    );
    let allowed = true;
    const runtime = await createCalendarTestRuntime({
      root,
      calendarId: 'dedicated-test',
      verify: async () => (allowed ? evidence : null),
      fetch,
      createId: () => ID,
    });
    expect(fetch).not.toHaveBeenCalled();
    expect(await runtime.sync()).toBe('synced');
    expect(await (await runtime.app.request(`/api/schedule/events/${ID}`)).json()).toMatchObject({
      title: 'remote',
      date: '2026-12-01',
      endDate: '2026-12-02',
    });
    const before = await readFile(path.join(root, 'schedule', 'state-v2.json'), 'utf8');
    const calls = fetch.mock.calls.length;
    allowed = false;
    await expect(runtime.sync()).rejects.toThrow();
    expect(fetch.mock.calls.length).toBe(calls);
    expect(await readFile(path.join(root, 'schedule', 'state-v2.json'), 'utf8')).toBe(before);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
