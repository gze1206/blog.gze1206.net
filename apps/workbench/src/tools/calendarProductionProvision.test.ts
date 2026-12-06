import { get } from 'node:http';
import { mkdtemp, mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { expect, it, vi } from 'vitest';
import { verifyIsolatedExchange } from './calendarOidc.js';
import { performProductionProvision } from './calendarProductionProvision.js';
import { openSmokeEvidence } from './calendarSmokeEvidence.js';
import { readGoogleCredentials } from '../server/adapters/googleCredentials.js';

const client = '123-fixture.apps.googleusercontent.com';
it.each(['valid', 'wrong-account', 'missing-refresh', 'uncertain'] as const)(
  'GH-208 AC-2 binds production provision to verified account: %s',
  async (mode) => {
    const root = await mkdtemp(join(homedir(), '.gh208-provision-'));
    try {
      const home = join(root, 'home');
      const repo = join(root, 'repo');
      await mkdir(home, { mode: 0o700 });
      await mkdir(repo, { mode: 0o700 });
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
        '--provision-production',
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
      const keys = {
        keys: [{ ...(await exportJWK(pair.publicKey)), kid: 'fixture', alg: 'RS256' }],
      };
      let nonce = '';
      let response: unknown;
      const token = vi.fn(async () => {
        const id_token = await new SignJWT({ nonce })
          .setProtectedHeader({ alg: 'RS256', kid: 'fixture' })
          .setIssuer('https://accounts.google.com')
          .setAudience(client)
          .setSubject(mode === 'wrong-account' ? '987654321' : '123456789')
          .setIssuedAt()
          .setExpirationTime('2m')
          .sign(pair.privateKey);
        response = {
          id_token,
          access_token: 'fixture-token',
          ...(mode === 'missing-refresh' ? {} : { refresh_token: 'fixture-refresh' }),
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
      const insert = vi.fn(async () => {
        if (mode === 'uncertain') throw new Error('fixture failure');
        return 'fixture@group.calendar.google.com';
      });
      const openBrowser = async (value: string) => {
        const auth = new URL(value);
        expect(auth.searchParams.get('access_type')).toBe('offline');
        nonce = auth.searchParams.get('nonce') ?? '';
        const target = new URL(auth.searchParams.get('redirect_uri') ?? '');
        target.searchParams.set('state', auth.searchParams.get('state') ?? '');
        target.searchParams.set('code', 'fixture-code');
        await new Promise<void>((done, reject) =>
          get(target, (res) => {
            res.resume();
            res.on('end', done);
          }).on('error', reject),
        );
      };
      const run = () =>
        performProductionProvision(args, {
          home,
          repo,
          openBrowser,
          transport: () => ({ token, verify, insert }),
        });
      if (mode === 'valid') await expect(run()).resolves.toBeUndefined();
      else await expect(run()).rejects.toThrow();
      const base = join(home, '.workbench-calendar-production');
      const profiles = await readdir(base);
      expect(profiles).toHaveLength(1);
      const profileName = profiles[0];
      if (!profileName) throw new Error('missing profile');
      const profile = join(base, profileName);
      const evidence = await openSmokeEvidence(profile);
      expect(evidence.snapshot().status).toBe(
        mode === 'valid' ? 'created' : mode === 'uncertain' ? 'creating' : 'prepared',
      );
      expect(insert).toHaveBeenCalledTimes(mode === 'valid' || mode === 'uncertain' ? 1 : 0);
      if (mode === 'valid' || mode === 'uncertain')
        expect(await readGoogleCredentials(join(profile, 'credentials.json'))).toMatchObject({
          subject: '123456789',
          refreshToken: 'fixture-refresh',
        });
      await expect(run()).rejects.toThrow();
      expect(insert).toHaveBeenCalledTimes(mode === 'valid' || mode === 'uncertain' ? 1 : 0);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  },
);
