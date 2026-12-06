import { describe, expect, it, vi } from 'vitest';
import { runSyntheticSmoke } from './calendarSyntheticSmoke.js';

describe('NOR-258 AC-33 offline calendar smoke', () => {
  it('requires the explicit synthetic flag', async () => {
    await expect(runSyntheticSmoke([])).rejects.toThrow();
    await expect(runSyntheticSmoke(['--synthetic', '--live'])).rejects.toThrow();
  });
  it('runs timed and all-day outbound CRUD entirely in synthetic storage', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('unexpected network'));
    try {
      await expect(runSyntheticSmoke(['--synthetic'])).resolves.toEqual({
        scenarios: 2,
        remaining: 0,
      });
      expect(fetch).not.toHaveBeenCalled();
    } finally {
      fetch.mockRestore();
    }
  });
});
