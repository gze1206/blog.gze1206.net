import { expect, it } from 'vitest';
import { createInboundEvidenceFetch } from './calendarInboundEvidenceFetch.js';

const base = 'https://www.googleapis.com/calendar/v3/calendars/fixture/events';
it.each([404, 410])(
  'requires listed cancellation and proof before normalizing GET %i',
  async (status) => {
    let listed: unknown[] = [];
    let proof = false;
    const underlying: typeof fetch = async (source) =>
      String(source).includes('?')
        ? Response.json({ items: listed, nextSyncToken: 'cursor' })
        : new Response(null, { status });
    const fetch = createInboundEvidenceFetch(underlying, 'fixture', async () => proof);
    await fetch(`${base}?syncToken=one`);
    proof = true;
    expect((await fetch(`${base}/abc`)).status).toBe(status);
    listed = [{ id: 'abc', status: 'cancelled' }];
    await fetch(`${base}?syncToken=two`);
    expect(await (await fetch(`${base}/abc`)).json()).toEqual({ id: 'abc', status: 'cancelled' });
    proof = false;
    expect((await fetch(`${base}/abc`)).status).toBe(status);
  },
);
