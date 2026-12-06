import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { createGoogleCredentials } from '../server/adapters/googleCredentials.js';
import { createSmokeEvidence } from './calendarSmokeEvidence.js';
import { readProductionProfile } from './calendarProductionReceipt.js';

it('GH-208 AC-2 accepts only a created profile bound to the same verified subject', async () => {
  const root = await mkdtemp(join(homedir(), '.gh208-receipt-'));
  try {
    const home = join(root, 'home');
    const repo = join(root, 'repo');
    const base = join(home, '.workbench-calendar-production');
    await mkdir(home, { mode: 0o700 });
    await mkdir(repo, { mode: 0o700 });
    await mkdir(base, { mode: 0o700 });
    const input = {
      home,
      repo,
      clientId: 'test.apps.googleusercontent.com',
      project: 'test-project',
      subject: '123456789',
    };
    const key = createHash('sha256')
      .update(`${input.clientId}\0${input.project}\0${input.subject}`)
      .digest('hex');
    const profile = join(base, key);
    await mkdir(profile, { mode: 0o700 });
    const evidence = await createSmokeEvidence(profile);
    await createGoogleCredentials(join(profile, 'credentials.json'), {
      clientId: input.clientId,
      clientSecret: 'secret',
      refreshToken: 'refresh',
      subject: input.subject,
    });
    await expect(readProductionProfile(input)).rejects.toThrow();
    await evidence.beginCalendar();
    await expect(readProductionProfile(input)).rejects.toThrow();
    await evidence.confirmCalendar('fixture@group.calendar.google.com');
    const result = await readProductionProfile(input);
    expect(result.calendarId).toBe('fixture@group.calendar.google.com');
    expect(result.profile).toBe(profile);
    expect(result.credentials.subject).toBe(input.subject);
    await expect(readProductionProfile({ ...input, subject: '987654321' })).rejects.toThrow();
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
