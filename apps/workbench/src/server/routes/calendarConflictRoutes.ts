import { Hono } from 'hono';
import { z } from 'zod';

const choiceSchema = z.object({ choice: z.enum(['local', 'remote']) }).strict();
export type ConflictApi = {
  list: () => Promise<unknown[]>;
  status?: () => 'disabled' | 'waiting' | 'complete' | 'deferred' | 'failed';
  resolve: (
    id: string,
    choice: 'local' | 'remote',
  ) => Promise<'resolved' | 'stale' | 'uncertain' | 'unsupported'>;
};

export function createCalendarConflictRoutes(api: ConflictApi): Hono {
  const routes = new Hono();
  routes.use('/api/calendar/conflicts*', async (c, next) => {
    const site = c.req.header('sec-fetch-site');
    const origin = c.req.header('origin');
    if (site && site !== 'same-origin' && site !== 'none')
      return c.json({ error: 'forbidden' }, 403);
    if (origin) {
      try {
        const parsed = new URL(origin);
        if (
          !['http:', 'https:'].includes(parsed.protocol) ||
          parsed.host !== new URL(c.req.url).host ||
          parsed.origin !== origin
        )
          return c.json({ error: 'forbidden' }, 403);
      } catch {
        return c.json({ error: 'forbidden' }, 403);
      }
    }
    if (
      c.req.method === 'POST' &&
      (!origin || !/^application\/json(?:\s*;|$)/iu.test(c.req.header('content-type') ?? ''))
    )
      return c.json({ error: 'forbidden' }, 403);
    await next();
  });
  routes.get('/api/calendar/conflicts', async (c) =>
    c.json({ conflicts: await api.list(), status: api.status?.() ?? 'disabled' }),
  );
  routes.post('/api/calendar/conflicts/:id', async (c) => {
    const id = c.req.param('id');
    if (!/^[a-f0-9]{64}$/u.test(id)) return c.json({ error: 'invalid request' }, 400);
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: 'invalid request' }, 400);
    }
    const parsed = choiceSchema.safeParse(body);
    if (!parsed.success) return c.json({ error: 'invalid request' }, 400);
    const result = await api.resolve(id, parsed.data.choice);
    return c.json({ result }, result === 'resolved' ? 200 : 409);
  });
  return routes;
}
