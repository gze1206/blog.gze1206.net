import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createSmokeEvidence } from './calendarSmokeEvidence.js';
import { readProvisionReceipt } from './calendarSmokeReceipt.js';

async function fixture(status: 'prepared' | 'creating' | 'created') {
  const root = await mkdtemp(join(tmpdir(), 'smoke-receipt-'));
  const home = join(root, 'home');
  const repo = join(root, 'repo');
  await mkdir(home, { mode: 0o700 });
  await mkdir(repo);
  const base = join(home, '.workbench-calendar-isolated');
  await mkdir(base, { mode: 0o700 });
  const input = {
    home,
    repo,
    clientId: 'fixture-client',
    project: 'fixture-project',
    subject: '123456789',
  };
  const key = createHash('sha256')
    .update(`${input.clientId}\0${input.project}\0${input.subject}`)
    .digest('hex');
  const profile = join(base, key);
  await mkdir(profile, { mode: 0o700 });
  const evidence = await createSmokeEvidence(profile);
  if (status !== 'prepared') await evidence.beginCalendar();
  if (status === 'created') await evidence.confirmCalendar('fixture@group.calendar.google.com');
  return { root, profile, input };
}
describe('NOR-258 AC-40 read-only provision receipt', () => {
  it('reads only a committed matching profile without modifying evidence', async () => {
    const f = await fixture('created');
    try {
      const before = await readFile(join(f.profile, 'evidence.json'), 'utf8');
      await expect(readProvisionReceipt(f.input)).resolves.toBe(
        'fixture@group.calendar.google.com',
      );
      expect(await readFile(join(f.profile, 'evidence.json'), 'utf8')).toBe(before);
      await expect(readProvisionReceipt({ ...f.input, subject: 'different' })).rejects.toThrow();
    } finally {
      await rm(f.root, { recursive: true, force: true });
    }
  });
  it.each(['prepared', 'creating'] as const)(
    'refuses %s without changing evidence',
    async (status) => {
      const f = await fixture(status);
      try {
        const before = await readFile(join(f.profile, 'evidence.json'), 'utf8');
        await expect(readProvisionReceipt(f.input)).rejects.toThrow();
        expect(await readFile(join(f.profile, 'evidence.json'), 'utf8')).toBe(before);
      } finally {
        await rm(f.root, { recursive: true, force: true });
      }
    },
  );
});
