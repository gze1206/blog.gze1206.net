import { createHash } from 'node:crypto';
import { get } from 'node:http';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { describe, expect, it, vi } from 'vitest';
import { createSmokeEvidence } from './calendarSmokeEvidence.js';
import { createSmokeSession } from './calendarSmokeSession.js';

const clientId = '123-fixture.apps.googleusercontent.com';
describe('NOR-258 AC-41 signed smoke session', () => {
  it.each(['valid', 'profile', 'subject', 'email', 'scope'] as const)(
    'handles %s before event requests',
    async (mode) => {
      const root = await mkdtemp(join(tmpdir(), 'smoke-session-'));
      const home = join(root, 'home');
      const repo = join(root, 'repo');
      await mkdir(home, { mode: 0o700 });
      await mkdir(repo);
      const base = join(home, '.workbench-calendar-isolated');
      await mkdir(base, { mode: 0o700 });
      const subjectFile = join(root, 'subject');
      await writeFile(subjectFile, 'Verified subject: 123456789\n', { mode: 0o600 });
      const project = 'fixture-project';
      const key = createHash('sha256')
        .update(`${clientId}\0${project}\0${'123456789'}`)
        .digest('hex');
      const profile = join(base, key);
      await mkdir(profile, { mode: 0o700 });
      const evidence = await createSmokeEvidence(profile);
      await evidence.beginCalendar();
      await evidence.confirmCalendar('fixture@group.calendar.google.com');
      const pair = await generateKeyPair('RS256', { extractable: true });
      const jwk = { ...(await exportJWK(pair.publicKey)), kid: 'fixture', alg: 'RS256' };
      let nonce = '';
      const network = vi
        .spyOn(globalThis, 'fetch')
        .mockRejectedValue(new Error('unexpected network'));
      const transport = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
        const url = String(input);
        expect(init?.redirect).toBe('error');
        if (url === 'https://oauth2.googleapis.com/token') {
          const id_token = await new SignJWT({
            nonce,
            email: mode === 'email' ? 'other@example.test' : 'fixture@example.test',
            email_verified: true,
          })
            .setProtectedHeader({ alg: 'RS256', kid: 'fixture' })
            .setIssuer('https://accounts.google.com')
            .setAudience(clientId)
            .setSubject(mode === 'subject' ? '987654321' : '123456789')
            .setIssuedAt()
            .setExpirationTime('2m')
            .sign(pair.privateKey);
          return Response.json({
            id_token,
            access_token: 'fixture-token',
            token_type: 'Bearer',
            scope:
              mode === 'scope'
                ? 'openid email https://www.googleapis.com/auth/calendar'
                : 'openid email https://www.googleapis.com/auth/calendar.app.created',
          });
        }
        if (url === 'https://www.googleapis.com/oauth2/v3/certs')
          return Response.json({ keys: [jwk] });
        if (
          url.startsWith(
            'https://www.googleapis.com/calendar/v3/calendars/fixture%40group.calendar.google.com/events?',
          )
        )
          return Response.json({ items: [], nextSyncToken: 'fixture-cursor' });
        throw new Error('unexpected request');
      });
      try {
        const run = createSmokeSession({
          home,
          repo,
          subjectFile,
          clientId,
          project: mode === 'profile' ? 'other-project' : project,
          email: 'fixture@example.test',
          fetch: transport,
          openBrowser: async (value) => {
            const url = new URL(value);
            nonce = url.searchParams.get('nonce') ?? '';
            expect(url.searchParams.get('scope')).toBe(
              'openid email https://www.googleapis.com/auth/calendar.app.created',
            );
            const target = new URL(url.searchParams.get('redirect_uri') ?? '');
            target.searchParams.set('state', url.searchParams.get('state') ?? '');
            target.searchParams.set('code', 'fixture-code');
            await new Promise<void>((done, reject) =>
              get(target, (res) => {
                res.resume();
                res.on('end', done);
              }).on('error', reject),
            );
          },
        });
        if (mode === 'valid') {
          const session = await run;
          expect(session.calendarId).toBe('fixture@group.calendar.google.com');
          await expect(session.list(null, null)).resolves.toMatchObject({ items: [] });
        } else await expect(run).rejects.toThrow();
        const eventCalls = transport.mock.calls.filter(([url]) =>
          String(url).includes('/calendar/v3/calendars/'),
        );
        expect(eventCalls).toHaveLength(mode === 'valid' ? 1 : 0);
        expect(network).not.toHaveBeenCalled();
      } finally {
        network.mockRestore();
        await rm(root, { recursive: true, force: true });
      }
    },
  );
});
