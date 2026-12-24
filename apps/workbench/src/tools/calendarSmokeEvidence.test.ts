import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createSmokeEvidence, openSmokeEvidence } from './calendarSmokeEvidence.js';

describe('NOR-258 AC-37 synthetic cleanup evidence', () => {
  it('persists creation intent before action and refuses repetition after reopen', async () => {
    const root = await mkdtemp(join(tmpdir(), 'smoke-evidence-'));
    try {
      const evidence = await createSmokeEvidence(root);
      await evidence.beginCalendar();
      const reopened = await openSmokeEvidence(root);
      expect(reopened.snapshot()).toEqual({ status: 'creating', events: [] });
      await expect(reopened.beginCalendar()).rejects.toThrow();
      expect((await stat(join(root, 'evidence.json'))).mode & 0o777).toBe(0o600);
      expect(await readFile(join(root, 'evidence.json'), 'utf8')).not.toContain('token');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
  it('records only confirmed calendar and explicitly tracked synthetic IDs', async () => {
    const root = await mkdtemp(join(tmpdir(), 'smoke-evidence-'));
    try {
      const evidence = await createSmokeEvidence(root);
      await evidence.beginCalendar();
      await expect(evidence.confirmCalendar('primary')).rejects.toThrow();
      await evidence.confirmCalendar('fixture-calendar');
      await evidence.trackEvent('fixture-event');
      const reopened = await openSmokeEvidence(root);
      expect(reopened.snapshot()).toEqual({
        status: 'created',
        calendarId: 'fixture-calendar',
        events: ['fixture-event'],
      });
      await expect(reopened.trackEvent('fixture-event')).rejects.toThrow();
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
