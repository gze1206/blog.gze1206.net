import { describe, expect, it } from 'vitest';
import { createSyntheticWrites } from './calendarSyntheticWrites.js';

describe('synthetic event writes', () => {
  it('creates, updates and cleans up a timed event on the bound calendar', async () => {
    const events = new Map<string, Record<string, unknown>>();
    const transport: typeof fetch = async (source, init) => {
      const url = new URL(String(source));
      expect(url.pathname).toMatch(
        /^\/calendar\/v3\/calendars\/isolated\/events(?:\/[a-v0-9]+)?$/u,
      );
      const body = init?.body
        ? (JSON.parse(String(init.body)) as Record<string, unknown>)
        : undefined;
      // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
      if (init?.method === 'POST') events.set(String(body?.id), body!);
      // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
      if (init?.method === 'PATCH') events.set(url.pathname.split('/').pop()!, body!);
      // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
      if (init?.method === 'DELETE') events.delete(url.pathname.split('/').pop()!);
      return new Response(null, { status: 204 });
    };
    const writes = createSyntheticWrites('isolated', transport);
    const id = await writes.create({
      summary: 'test',
      start: { dateTime: '2026-12-06T10:00:00Z' },
      end: { dateTime: '2026-12-06T11:00:00Z' },
    });
    await writes.update(id, { summary: 'updated' });
    expect(events.get(id)?.summary).toBe('updated');
    await writes.remove(id);
    expect(events.size).toBe(0);
    expect(writes.evidence()).toEqual([{ id, state: 'deleted' }]);
    await expect(writes.remove('untracked')).rejects.toThrow();
    expect(() => createSyntheticWrites('primary', transport)).toThrow();
  });
  it('retains an uncertain reserved ID if insert fails', async () => {
    const writes = createSyntheticWrites('isolated', async () => {
      throw new Error('network');
    });
    await expect(writes.create({ summary: 'test' })).rejects.toThrow();
    expect(writes.evidence()).toEqual([{ id: expect.any(String), state: 'uncertain' }]);
  });
});
