import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { GOOGLE_CALENDAR_SCOPE } from '../server/adapters/googleCalendarHttp.js';
import { createCalendarTestRuntime } from '../server/testing/calendarRuntime.js';

/** This executable experiment has no live transport, account input, or calendar input. */
export async function runSyntheticSmoke(
  args: readonly string[],
): Promise<{ scenarios: number; remaining: number }> {
  if (args.length !== 1 || args[0] !== '--synthetic') throw new Error('synthetic opt-in required');
  const root = await mkdtemp(join(tmpdir(), 'workbench-synthetic-smoke-'));
  const events = new Map<string, Record<string, unknown>>();
  const created = new Set<string>();
  let version = 0;
  let nextId = 0;
  try {
    const runtime = await createCalendarTestRuntime({
      root,
      calendarId: 'synthetic-test',
      createId: () => `01ARZ3NDEKTSV4RRFFQ69G5FA${nextId++}`,
      verify: async () => ({
        calendarId: 'synthetic-test',
        primary: false,
        role: 'owner',
        appCreated: true,
        scope: GOOGLE_CALENDAR_SCOPE,
      }),
      fetch: async (address, init) => {
        const url = new URL(address);
        const base = '/calendar/v3/calendars/synthetic-test/events';
        if (url.origin !== 'https://www.googleapis.com' || !url.pathname.startsWith(base))
          throw new Error('invalid synthetic request');
        const method = init?.method ?? 'GET';
        const id = url.pathname.slice(base.length + 1);
        const previous = events.get(id);
        if (method === 'GET')
          return previous ? Response.json(previous) : new Response(null, { status: 404 });
        if (method === 'POST') {
          const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
          if (typeof body.id !== 'string' || events.has(body.id))
            return new Response(null, { status: 409 });
          const value = { ...body, etag: `"v${++version}"` };
          events.set(body.id, value);
          created.add(body.id);
          return Response.json(value);
        }
        if (
          !previous ||
          !created.has(id) ||
          new Headers(init?.headers).get('if-match') !== previous.etag
        )
          return new Response(null, { status: 412 });
        if (method === 'PATCH') {
          const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
          if (body.location === null) delete body.location;
          const value = { ...previous, ...body, etag: `"v${++version}"` };
          events.set(id, value);
          return Response.json(value);
        }
        if (method === 'DELETE') {
          events.delete(id);
          return new Response(null, { status: 204 });
        }
        return new Response(null, { status: 405 });
      },
    });
    const samples = [
      { title: 'Synthetic all-day', date: '2026-12-01', endDate: '2026-12-02' },
      { title: 'Synthetic timed', date: '2026-12-03', time: '10:00', endTime: '11:00' },
    ];
    for (const input of samples) {
      const creation = await runtime.app.request('/api/schedule/events', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(input),
      });
      if (!creation.ok) throw new Error('synthetic create failed');
      const result = (await creation.json()) as { id?: string; event?: { id?: string } };
      const id = result.id ?? result.event?.id;
      if (!id || (await runtime.send(id)) !== 'sent') throw new Error('synthetic send failed');
      const update = await runtime.app.request(`/api/schedule/events/${id}`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          scope: 'all',
          occurrenceDate: input.date,
          event: { ...input, title: `${input.title} updated` },
        }),
      });
      if (!update.ok || (await runtime.send(id)) !== 'sent')
        throw new Error('synthetic update failed');
      const deletion = await runtime.app.request(
        `/api/schedule/events/${id}?scope=all&date=${input.date}`,
        { method: 'DELETE' },
      );
      if (!deletion.ok || (await runtime.send(id)) !== 'sent')
        throw new Error('synthetic delete failed');
    }
    return { scenarios: samples.length, remaining: events.size };
  } finally {
    for (const id of created) events.delete(id);
    await rm(root, { recursive: true, force: true });
  }
}
