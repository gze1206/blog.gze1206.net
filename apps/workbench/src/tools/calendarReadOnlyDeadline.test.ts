import { describe, expect, it, vi } from 'vitest';
import { countReadOnlyPages } from './calendarReadOnly.js';

describe('NOR-258 AC-43 read-only pagination deadline', () => {
  it('uses one budget across pages, aborts in-flight work and refuses partial count', async () => {
    vi.useFakeTimers();
    let signal: AbortSignal | undefined;
    const list = vi.fn(async (_sync: null, page: string | null, current: AbortSignal) => {
      signal = current;
      if (page === null) {
        await new Promise((done) => setTimeout(done, 80));
        return { items: [{}], nextPageToken: 'next' };
      }
      return await new Promise<never>((_done, reject) =>
        current.addEventListener('abort', () => reject(new Error('aborted')), { once: true }),
      );
    });
    try {
      const promise = countReadOnlyPages({ list }, 100);
      const checked = expect(promise).rejects.toThrow('pagination deadline exceeded');
      await vi.advanceTimersByTimeAsync(80);
      expect(list).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(20);
      await checked;
      expect(signal?.aborted).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
  it('returns the complete count when pages finish within budget', async () => {
    const list = vi.fn(async (_sync: null, page: string | null, _signal: AbortSignal) =>
      page === null ? { items: [{}, {}], nextPageToken: 'next' } : { items: [{}] },
    );
    await expect(countReadOnlyPages({ list }, 1000)).resolves.toBe(3);
  });
  it('does not continue if an injected request ignores cancellation and resolves late', async () => {
    vi.useFakeTimers();
    const list = vi.fn(async () => {
      await new Promise((done) => setTimeout(done, 200));
      return { items: [{}], nextPageToken: 'next' };
    });
    try {
      const pending = countReadOnlyPages({ list }, 100);
      const checked = expect(pending).rejects.toThrow('pagination deadline exceeded');
      await vi.advanceTimersByTimeAsync(100);
      await checked;
      await vi.advanceTimersByTimeAsync(100);
      expect(list).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});
