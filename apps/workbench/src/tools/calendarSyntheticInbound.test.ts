import { describe, expect, it, vi } from 'vitest';
import { runSyntheticInboundSmoke } from './calendarSyntheticInbound.js';

describe('NOR-258 AC-34 synthetic inbound smoke', () => {
  it('receives remote CRUD, reopens storage and resolves a two-sided conflict without network', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('unexpected network'));
    try {
      await expect(runSyntheticInboundSmoke()).resolves.toEqual({
        inbound: 2,
        reopened: true,
        conflict: 'local',
        remaining: 0,
      });
      expect(fetch).not.toHaveBeenCalled();
    } finally {
      fetch.mockRestore();
    }
  });
});
