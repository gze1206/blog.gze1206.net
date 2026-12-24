import { randomBytes } from 'node:crypto';

type State = 'uncertain' | 'created' | 'deleted';

/** Run-scoped guard; caller must supply the receipt-bound authenticated transport. */
export function createSyntheticWrites(calendarId: string, transport: typeof fetch) {
  if (
    !/^[A-Za-z0-9._@-]{1,320}$/u.test(calendarId) ||
    ['primary', '.', '..'].includes(calendarId.toLowerCase())
  )
    throw new Error('calendar rejected');
  const base = `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events`;
  const states = new Map<string, State>();
  async function send(url: string, method: string, body?: object) {
    const response = await transport(url, {
      method,
      redirect: 'error',
      headers: { 'content-type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    if (!response.ok || response.redirected || (response.url && response.url !== url))
      throw new Error('event request uncertain');
  }
  function requireActive(id: string) {
    if (states.get(id) !== 'created') throw new Error('event not tracked');
  }
  return {
    async create(event: Record<string, unknown>) {
      const id = randomBytes(16).toString('hex');
      states.set(id, 'uncertain');
      await send(base, 'POST', { ...event, id });
      states.set(id, 'created');
      return id;
    },
    async update(id: string, event: Record<string, unknown>) {
      requireActive(id);
      if ('id' in event) throw new Error('event id rejected');
      states.set(id, 'uncertain');
      await send(`${base}/${id}`, 'PATCH', event);
      states.set(id, 'created');
    },
    async remove(id: string) {
      if (!states.has(id) || states.get(id) === 'deleted') throw new Error('event not tracked');
      states.set(id, 'uncertain');
      await send(`${base}/${id}`, 'DELETE');
      states.set(id, 'deleted');
    },
    evidence() {
      return [...states].map(([id, state]) => ({ id, state }));
    },
  };
}
