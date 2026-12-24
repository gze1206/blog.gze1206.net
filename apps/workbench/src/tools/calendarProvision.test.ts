import { get } from 'node:http';
import { mkdtemp, mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { describe, expect, it, vi } from 'vitest';
import { verifyIsolatedExchange } from './calendarOidc.js';
import { runProvisionCommand } from './calendarProvisionCommand.js';
import { performIsolatedProvision } from './calendarProvision.js';
import { openSmokeEvidence } from './calendarSmokeEvidence.js';

const client = '123-fixture.apps.googleusercontent.com';
async function setup(mode: 'valid' | 'mismatch' | 'uncertain', block?: Promise<void>) {
  const root = await mkdtemp(join(tmpdir(), 'provision-entry-'));
  const home = join(root, 'home');
  const repo = join(root, 'repo');
  await mkdir(home, { mode: 0o700 });
  await mkdir(repo);
  const credentials = join(root, 'client.json');
  const subjectFile = join(root, 'subject');
  await writeFile(
    credentials,
    JSON.stringify({
      installed: {
        client_id: client,
        client_secret: 'fixture-secret',
        project_id: 'fixture-project',
      },
    }),
    { mode: 0o600 },
  );
  await writeFile(subjectFile, 'Verified subject: 123456789\n', { mode: 0o600 });
  const args = [
    '--provision-isolated',
    '--credentials',
    credentials,
    '--client-id',
    client,
    '--project',
    'fixture-project',
    '--email',
    'fixture@example.test',
    '--subject-file',
    subjectFile,
  ];
  const pair = await generateKeyPair('RS256', { extractable: true });
  const keys = { keys: [{ ...(await exportJWK(pair.publicKey)), alg: 'RS256', kid: 'fixture' }] };
  let nonce = '';
  let response: unknown;
  const insert = vi.fn(async () => {
    if (mode === 'uncertain') throw new Error('fixture failure');
    return 'fixture@group.calendar.google.com';
  });
  const token = vi.fn(async () => {
    const id_token = await new SignJWT({ nonce })
      .setProtectedHeader({ alg: 'RS256', kid: 'fixture' })
      .setIssuer('https://accounts.google.com')
      .setAudience(client)
      .setSubject(mode === 'mismatch' ? '987654321' : '123456789')
      .setIssuedAt()
      .setExpirationTime('2m')
      .sign(pair.privateKey);
    response = {
      id_token,
      access_token: 'fixture-token',
      token_type: 'Bearer',
      scope: 'openid https://www.googleapis.com/auth/calendar.app.created',
    };
    return response;
  });
  const verify = vi.fn(async (subject: string, value: string) => {
    await verifyIsolatedExchange({
      keys,
      clientId: client,
      expectedSubject: subject,
      nonce: value,
      exchange: async () => response,
    });
  });
  const browser = vi.fn(async (value: string) => {
    const auth = new URL(value);
    nonce = auth.searchParams.get('nonce') ?? '';
    if (block) await block;
    const target = new URL(auth.searchParams.get('redirect_uri') ?? '');
    target.searchParams.set('state', auth.searchParams.get('state') ?? '');
    target.searchParams.set('code', 'fixture-code');
    await new Promise<void>((done, reject) =>
      get(target, (res) => {
        res.resume();
        res.on('end', done);
      }).on('error', reject),
    );
  });
  const run = () =>
    runProvisionCommand(args, {
      run: async (parsed) =>
        performIsolatedProvision(parsed, {
          home,
          repo,
          openBrowser: browser,
          transport: () => ({ token, verify, insert }),
        }),
    });
  const evidence = async () => {
    const base = join(home, '.workbench-calendar-isolated');
    const names = await readdir(base);
    const name = names[0];
    if (!name) throw new Error('missing profile');
    return openSmokeEvidence(join(base, name));
  };
  return { root, run, evidence, insert, browser };
}

describe('NOR-258 AC-39 composed provision boundary', () => {
  it('uses a ten minute consent window and a separate two minute exchange window', async () => {
    const fixture = await setup('valid');
    const timers = vi.spyOn(globalThis, 'setTimeout');
    try {
      await fixture.run();
      expect(timers.mock.calls.some((call) => call[1] === 600000)).toBe(true);
      expect(timers.mock.calls.some((call) => call[1] === 120000)).toBe(true);
    } finally {
      timers.mockRestore();
      await rm(fixture.root, { recursive: true, force: true });
    }
  });
  it.each([
    ['valid', 'created', 1],
    ['mismatch', 'prepared', 0],
    ['uncertain', 'creating', 1],
  ] as const)('preserves %s outcome without external requests', async (mode, status, attempts) => {
    const fixture = await setup(mode);
    const fetch = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('unexpected network'));
    try {
      if (mode === 'valid') await expect(fixture.run()).resolves.toBeUndefined();
      else await expect(fixture.run()).rejects.toThrow();
      expect(fixture.insert).toHaveBeenCalledTimes(attempts);
      expect((await fixture.evidence()).snapshot().status).toBe(status);
      await expect(fixture.run()).rejects.toThrow();
      expect(fixture.insert).toHaveBeenCalledTimes(attempts);
      expect(fetch).not.toHaveBeenCalled();
    } finally {
      fetch.mockRestore();
      await rm(fixture.root, { recursive: true, force: true });
    }
  });
  it('rejects a concurrent invocation before a second browser or create', async () => {
    let release = () => {};
    const block = new Promise<void>((done) => {
      release = done;
    });
    const fixture = await setup('valid', block);
    try {
      const first = fixture.run();
      await vi.waitFor(() => expect(fixture.browser).toHaveBeenCalledOnce());
      await expect(fixture.run()).rejects.toThrow();
      expect(fixture.browser).toHaveBeenCalledOnce();
      expect(fixture.insert).not.toHaveBeenCalled();
      release();
      await expect(first).resolves.toBeUndefined();
      expect(fixture.insert).toHaveBeenCalledOnce();
    } finally {
      release();
      await rm(fixture.root, { recursive: true, force: true });
    }
  });
});
