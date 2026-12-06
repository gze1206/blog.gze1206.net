import { createHash } from 'node:crypto';
import { get } from 'node:http';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { expect, it } from 'vitest';
import {
  createGoogleCredentials,
  readGoogleCredentials,
} from '../server/adapters/googleCredentials.js';
import { createSmokeEvidence } from './calendarSmokeEvidence.js';
import { verifyIsolatedExchange } from './calendarOidc.js';
import { reauthorizeProductionCalendar } from './calendarProductionReauth.js';

it.each(['valid', 'wrong-subject', 'missing-refresh'] as const)(
  'GH-208 AC-2 reauthorizes only the pinned account: %s',
  async (mode) => {
    const root = await mkdtemp(join(homedir(), '.gh208-reauth-'));
    try {
      const home = join(root, 'home');
      const repo = join(root, 'repo');
      await mkdir(home, { mode: 0o700 });
      await mkdir(repo, { mode: 0o700 });
      const subjectFile = join(root, 'subject');
      await writeFile(subjectFile, 'Verified subject: 123456789\n', { mode: 0o600 });
      const clientId = '123-fixture.apps.googleusercontent.com';
      const project = 'fixture-project';
      const base = join(home, '.workbench-calendar-production');
      await mkdir(base, { mode: 0o700 });
      const key = createHash('sha256')
        .update(`${clientId}\0${project}\0${'123456789'}`)
        .digest('hex');
      const profile = join(base, key);
      await mkdir(profile, { mode: 0o700 });
      const credentials = join(profile, 'credentials.json');
      const original = {
        clientId,
        clientSecret: 'secret',
        refreshToken: 'old-refresh',
        subject: '123456789',
      };
      await createGoogleCredentials(credentials, original);
      const evidence = await createSmokeEvidence(profile);
      await evidence.beginCalendar();
      await evidence.confirmCalendar('fixture@group.calendar.google.com');
      const pair = await generateKeyPair('RS256', { extractable: true });
      const keys = {
        keys: [{ ...(await exportJWK(pair.publicKey)), kid: 'fixture', alg: 'RS256' }],
      };
      let nonce = '';
      let response: unknown;
      const token = async () => {
        const id_token = await new SignJWT({ nonce })
          .setProtectedHeader({ alg: 'RS256', kid: 'fixture' })
          .setIssuer('https://accounts.google.com')
          .setAudience(clientId)
          .setSubject(mode === 'wrong-subject' ? '987654321' : '123456789')
          .setIssuedAt()
          .setExpirationTime('2m')
          .sign(pair.privateKey);
        response = {
          id_token,
          access_token: 'fixture-token',
          ...(mode === 'missing-refresh' ? {} : { refresh_token: 'new-refresh' }),
          token_type: 'Bearer',
          scope: 'openid https://www.googleapis.com/auth/calendar.app.created',
        };
        return response;
      };
      const verify = async (subject: string, value: string) => {
        await verifyIsolatedExchange({
          keys,
          clientId,
          expectedSubject: subject,
          nonce: value,
          exchange: async () => response,
        });
      };
      const openBrowser = async (address: string) => {
        const auth = new URL(address);
        nonce = auth.searchParams.get('nonce') ?? '';
        const target = new URL(auth.searchParams.get('redirect_uri') ?? '');
        target.searchParams.set('state', auth.searchParams.get('state') ?? '');
        target.searchParams.set('code', 'fixture-code');
        await new Promise<void>((resolve, reject) =>
          get(target, (res) => {
            res.resume();
            res.on('end', resolve);
          }).on('error', reject),
        );
      };
      const run = () =>
        reauthorizeProductionCalendar(
          { home, repo, clientId, project, subjectFile },
          { openBrowser, transport: () => ({ token, verify }) },
        );
      if (mode === 'valid') await expect(run()).resolves.toBeUndefined();
      else await expect(run()).rejects.toThrow();
      expect(await readGoogleCredentials(credentials)).toEqual({
        ...original,
        refreshToken: mode === 'valid' ? 'new-refresh' : 'old-refresh',
      });
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  },
);
