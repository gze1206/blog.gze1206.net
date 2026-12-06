import { describe, expect, it, vi } from 'vitest';
import { runCalendarDryRun } from './calendarDryRun.js';

describe('isolated calendar dry run', () => {
  it('requires an explicit opt-in and rejects additional arguments', async () => {
    await expect(runCalendarDryRun([])).rejects.toThrow('explicit opt-in required');
    await expect(runCalendarDryRun(['--dry-run', '--live'])).rejects.toThrow(
      'explicit opt-in required',
    );
  });

  it('uses synthetic responses without calling global fetch', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('unexpected network'));
    try {
      await expect(runCalendarDryRun(['--dry-run'])).resolves.toEqual({ events: 0 });
      expect(fetch).not.toHaveBeenCalled();
    } finally {
      fetch.mockRestore();
    }
  });
});
