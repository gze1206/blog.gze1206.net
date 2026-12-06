import { rm } from 'node:fs/promises';
import { describe, expect, it, vi } from 'vitest';
import { openSmokeEvidence } from './calendarSmokeEvidence.js';
import { runSyntheticProvision } from './calendarSyntheticProvision.js';

describe('NOR-258 AC-38 synthetic provision entry', () => {
  it('rejects default or extra arguments before any network', async () => {
    await expect(runSyntheticProvision([])).rejects.toThrow();
    await expect(runSyntheticProvision(['--synthetic-provision', '--live'])).rejects.toThrow();
  });
  it.each([
    ['valid', 'created', 1],
    ['mismatch', 'prepared', 0],
    ['scope', 'prepared', 0],
    ['uncertain', 'creating', 1],
  ] as const)('records %s outcome without network', async (mode, status, attempts) => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('unexpected network'));
    let root = '';
    try {
      const result = await runSyntheticProvision(['--synthetic-provision'], mode);
      root = result.root;
      expect(result.status).toBe(status);
      expect(result.attempts).toBe(attempts);
      const evidence = await openSmokeEvidence(root);
      expect(evidence.snapshot().status).toBe(status);
      if (status !== 'prepared') await expect(evidence.beginCalendar()).rejects.toThrow();
      expect(fetch).not.toHaveBeenCalled();
    } finally {
      fetch.mockRestore();
      if (root) await rm(root, { recursive: true, force: true });
    }
  });
});
