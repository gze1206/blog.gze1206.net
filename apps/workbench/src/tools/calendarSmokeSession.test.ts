import { createHash } from 'node:crypto';
import { get } from 'node:http';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { describe, expect, it, vi } from 'vitest';
import { createSmokeEvidence } from './calendarSmokeEvidence.js';
import { performReadOnly } from './calendarReadOnly.js';
import { runReadOnlyCommand } from './calendarReadOnlyCommand.js';
import { createSmokeWriteSession } from './calendarSmokeSession.js';
import { runWriteCommand } from './calendarWriteCommand.js';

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
      const credentials = join(root, 'client.json');
      const project = 'fixture-project';
      await writeFile(
        credentials,
        JSON.stringify({
          installed: {
            client_id: clientId,
            client_secret: 'fixture-secret',
            project_id: mode === 'profile' ? 'other-project' : project,
          },
        }),
        { mode: 0o600 },
      );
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
          expect(init?.body).toBeInstanceOf(URLSearchParams);
          expect((init?.body as URLSearchParams).get('client_secret')).toBe('fixture-secret');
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
        const args = [
          '--read-only',
          '--credentials',
          credentials,
          '--client-id',
          clientId,
          '--project',
          mode === 'profile' ? 'other-project' : project,
          '--email',
          'fixture@example.test',
          '--subject-file',
          subjectFile,
        ];
        const run = runReadOnlyCommand(args, {
          run: (parsed) =>
            performReadOnly(parsed, {
              home,
              repo,
              transport: (id) => {
                expect(id).toBe('fixture@group.calendar.google.com');
                return transport;
              },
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
            }),
        });
        if (mode === 'valid') await expect(run).resolves.toBe(0);
        else await expect(run).rejects.toThrow();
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

describe('signed smoke write session', () => {
  it.each(['valid', 'profile', 'scope'] as const)(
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
      const credentials = join(root, 'client.json');
      const project = 'fixture-project';
      await writeFile(
        credentials,
        JSON.stringify({
          installed: {
            client_id: clientId,
            client_secret: 'fixture-secret',
            project_id: mode === 'profile' ? 'other-project' : project,
          },
        }),
        { mode: 0o600 },
      );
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
      let createdId = '';
      let version = 0;
      const transport = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
        const url = String(input);
        expect(init?.redirect).toBe('error');
        if (url === 'https://oauth2.googleapis.com/token') {
          expect(init?.body).toBeInstanceOf(URLSearchParams);
          expect((init?.body as URLSearchParams).get('client_secret')).toBe('fixture-secret');
          const id_token = await new SignJWT({
            nonce,
            email: 'fixture@example.test',
            email_verified: true,
          })
            .setProtectedHeader({ alg: 'RS256', kid: 'fixture' })
            .setIssuer('https://accounts.google.com')
            .setAudience(clientId)
            .setSubject('123456789')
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
          url ===
            'https://www.googleapis.com/calendar/v3/calendars/fixture%40group.calendar.google.com/events' &&
          init?.method === 'POST'
        ) {
          expect(new Headers(init.headers).get('authorization')).toBe('Bearer fixture-token');
          expect(JSON.parse(String(init.body)).start.dateTime).toBe('2026-01-01T00:00:00Z');
          createdId = JSON.parse(String(init.body)).id as string;
          return Response.json({ id: createdId, etag: '"v1"' });
        }
        if (url.endsWith(`/events/${createdId}`) && init?.method === 'PATCH') {
          expect(new Headers(init.headers).get('if-match')).toBe('"v1"');
          version++;
          return Response.json({ id: createdId, etag: '"v2"' });
        }
        if (url.endsWith(`/events/${createdId}`) && init?.method === 'DELETE') {
          expect(new Headers(init.headers).get('if-match')).toBe('"v2"');
          version++;
          return new Response(null, { status: 204 });
        }
        if (
          url.startsWith(
            'https://www.googleapis.com/calendar/v3/calendars/fixture%40group.calendar.google.com/events?',
          )
        )
          return Response.json({ items: [], nextSyncToken: 'fixture-cursor' });
        throw new Error('unexpected request');
      });
      try {
        const run = createSmokeWriteSession({
          home,
          repo,
          subjectFile,
          clientId,
          project: mode === 'profile' ? 'other-project' : project,
          email: 'fixture@example.test',
          clientSecret: 'fixture-secret',
          fetch: transport,
          insertFetch: transport,
          openBrowser: async (value) => {
            const url = new URL(value);
            nonce = url.searchParams.get('nonce') ?? '';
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
        }).then(async (session) => {
          await expect(
            session.update('0123456789abcdef0123456789abcdef', { summary: 'other' }),
          ).rejects.toThrow();
          await expect(session.remove('0123456789abcdef0123456789abcdef')).rejects.toThrow();
          const id = await session.create({
            summary: 'fixture',
            start: { dateTime: '2026-01-01T00:00:00Z' },
            end: { dateTime: '2026-01-01T01:00:00Z' },
          });
          await session.update(id, { summary: 'changed' });
          await session.remove(id);
          expect(session.evidence()).toEqual([{ id, state: 'deleted' }]);
          await expect(session.remove(id)).rejects.toThrow();
          return id;
        });
        if (mode === 'valid') {
          await expect(run).resolves.toMatch(/^[a-f0-9]{32}$/u);
          expect(version).toBe(2);
        } else await expect(run).rejects.toThrow();
        const eventCalls = transport.mock.calls.filter(([url]) =>
          String(url).includes('/calendar/v3/calendars/'),
        );
        expect(eventCalls).toHaveLength(mode === 'valid' ? 3 : 0);
        expect(network).not.toHaveBeenCalled();
      } finally {
        network.mockRestore();
        await rm(root, { recursive: true, force: true });
      }
    },
  );
});

describe('signed live CLI wiring', () => {
  it.each(['valid', 'profile', 'scope'] as const)(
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
      const credentials = join(root, 'client.json');
      const project = 'fixture-project';
      await writeFile(
        credentials,
        JSON.stringify({
          installed: {
            client_id: clientId,
            client_secret: 'fixture-secret',
            project_id: mode === 'profile' ? 'other-project' : project,
          },
        }),
        { mode: 0o600 },
      );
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
      let createdId = '';
      let version = 0;
      const transport = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
        const url = String(input);
        expect(init?.redirect).toBe('error');
        if (url === 'https://oauth2.googleapis.com/token') {
          expect(init?.body).toBeInstanceOf(URLSearchParams);
          expect((init?.body as URLSearchParams).get('client_secret')).toBe('fixture-secret');
          const id_token = await new SignJWT({
            nonce,
            email: 'fixture@example.test',
            email_verified: true,
          })
            .setProtectedHeader({ alg: 'RS256', kid: 'fixture' })
            .setIssuer('https://accounts.google.com')
            .setAudience(clientId)
            .setSubject('123456789')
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
          url ===
            'https://www.googleapis.com/calendar/v3/calendars/fixture%40group.calendar.google.com/events' &&
          init?.method === 'POST'
        ) {
          expect(new Headers(init.headers).get('authorization')).toBe('Bearer fixture-token');
          const start = JSON.parse(String(init.body)).start as Record<string, string>;
          expect(start.dateTime ?? start.date).toBe(
            version === 0 ? '2026-12-03T10:00:00Z' : '2026-12-01',
          );
          createdId = JSON.parse(String(init.body)).id as string;
          return Response.json({ id: createdId, etag: '"v1"' });
        }
        if (url.endsWith(`/events/${createdId}`) && init?.method === 'PATCH') {
          expect(new Headers(init.headers).get('if-match')).toBe('"v1"');
          version++;
          return Response.json({ id: createdId, etag: '"v2"' });
        }
        if (url.endsWith(`/events/${createdId}`) && init?.method === 'DELETE') {
          expect(new Headers(init.headers).get('if-match')).toBe('"v2"');
          version++;
          return new Response(null, { status: 204 });
        }
        if (
          url.startsWith(
            'https://www.googleapis.com/calendar/v3/calendars/fixture%40group.calendar.google.com/events?',
          )
        )
          return Response.json({ items: [], nextSyncToken: 'fixture-cursor' });
        throw new Error('unexpected request');
      });
      try {
        const args = [
          '--live-synthetic',
          '--credentials',
          credentials,
          '--client-id',
          clientId,
          '--project',
          mode === 'profile' ? 'other-project' : project,
          '--email',
          'fixture@example.test',
          '--subject-file',
          subjectFile,
        ];
        const deps = {
          home,
          repo,
          transport: () => transport,
          insertFetch: transport,
          openBrowser: async (value: string) => {
            const url = new URL(value);
            nonce = url.searchParams.get('nonce') ?? '';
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
        };
        await expect(runWriteCommand([], deps)).rejects.toThrow();
        expect(transport).not.toHaveBeenCalled();
        const run = runWriteCommand(args, deps);
        if (mode === 'valid') {
          await expect(run).resolves.toBe(2);
          expect(version).toBe(4);
        } else await expect(run).rejects.toThrow();
        const eventCalls = transport.mock.calls.filter(([url]) =>
          String(url).includes('/calendar/v3/calendars/'),
        );
        expect(eventCalls).toHaveLength(mode === 'valid' ? 6 : 0);
        expect(network).not.toHaveBeenCalled();
      } finally {
        network.mockRestore();
        await rm(root, { recursive: true, force: true });
      }
    },
  );
});
