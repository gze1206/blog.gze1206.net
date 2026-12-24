import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { get } from 'node:http';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { expect, it, vi } from 'vitest';
import { createSmokeEvidence } from './calendarSmokeEvidence.js';
import { runInboundCommand } from './calendarInboundCommand.js';

const fake = vi.hoisted(() => ({
  event: undefined as Record<string, unknown> | undefined,
  request: vi.fn(),
}));
vi.mock('node:https', () => ({ default: { request: fake.request } }));

it.each([404, 410, 0, 1, 2])(
  'handles signed ID-only tombstones with GET %i or missing delete proof',
  async (missingStatus) => {
    const root = await mkdtemp(join(tmpdir(), 'inbound-smoke-test-'));
    const home = join(root, 'home');
    const repo = join(root, 'repo');
    const subjectFile = join(root, 'subject');
    const credentials = join(root, 'client.json');
    const clientId = '123-fixture.apps.googleusercontent.com';
    const project = 'fixture-project';
    await mkdir(home, { mode: 0o700 });
    await mkdir(repo);
    const base = join(home, '.workbench-calendar-isolated');
    await mkdir(base, { mode: 0o700 });
    await writeFile(subjectFile, 'Verified subject: 123456789\n', { mode: 0o600 });
    await writeFile(
      credentials,
      JSON.stringify({
        installed: { client_id: clientId, client_secret: 'fixture-secret', project_id: project },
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
    let deleted = false;
    const fixtures: Record<string, unknown>[] = [];
    const stages: string[] = [];
    const diagnostics: string[] = [];
    fake.event = undefined;
    fake.request.mockImplementation((address, options, callback) => {
      expect(options.headers.authorization).toBe('Bearer fixture-token');
      const req = new EventEmitter() as EventEmitter & { end: () => void; destroy: () => void };
      req.destroy = () => {};
      req.end = () => {
        const item = fake.event;
        const url = new URL(String(address));
        const cursor = url.searchParams.get('syncToken');
        const secondPage = url.searchParams.get('pageToken') === 'page-two';
        const body = url.pathname.endsWith('/events')
          ? secondPage
            ? {
                timeZone: 'UTC',
                items: [
                  missingStatus === 0 && !deleted
                    ? { id: item?.id }
                    : (missingStatus === 1 && item?.etag === '"v2"' && !deleted) ||
                        (missingStatus === 2 && deleted)
                      ? { ...item, recurrence: [] }
                      : item,
                  { id: 'historic-deleted' },
                ],
                nextSyncToken:
                  cursor === null ? 'cursor-1' : cursor === 'cursor-1' ? 'cursor-2' : 'cursor-3',
              }
            : {
                timeZone: 'UTC',
                items: [{ id: 'historic-live', summary: 'unrelated' }],
                nextPageToken: 'page-two',
              }
          : item;
        if (url.pathname.endsWith('/events'))
          expect(cursor).toBe(deleted ? 'cursor-2' : item?.etag === '"v2"' ? 'cursor-1' : null);
        const res = Readable.from([
          Buffer.from(
            JSON.stringify(body)
              .replaceAll('2026-12-03T10:00:00Z', '2026-12-03T19:00:00+09:00')
              .replaceAll('2026-12-03T11:00:00Z', '2026-12-03T20:00:00+09:00'),
          ),
        ]) as Readable & {
          statusCode: number;
        };
        res.statusCode = deleted && !url.pathname.endsWith('/events') ? missingStatus : 200;
        queueMicrotask(() => callback(res));
      };
      return req;
    });
    const transport: typeof fetch = async (input, init) => {
      const url = String(input);
      if (url === 'https://oauth2.googleapis.com/token') {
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
          scope: 'openid email https://www.googleapis.com/auth/calendar.app.created',
        });
      }
      if (url === 'https://www.googleapis.com/oauth2/v3/certs')
        return Response.json({ keys: [jwk] });
      if (init?.method === 'POST' && url.includes('/calendar/v3/')) {
        deleted = false;
        fake.event = { ...JSON.parse(String(init.body)), etag: '"v1"', status: 'confirmed' };
        fixtures.push(fake.event as Record<string, unknown>);
        return Response.json({ id: fake.event?.id, etag: '"v1"' });
      }
      if (init?.method === 'PATCH' && url.endsWith(`/events/${fake.event?.id}`)) {
        expect(new Headers(init.headers).get('if-match')).toBe('"v1"');
        fake.event = { ...fake.event, ...JSON.parse(String(init.body)), etag: '"v2"' };
        return Response.json({ id: fake.event?.id, etag: '"v2"' });
      }
      if (init?.method === 'DELETE' && url.endsWith(`/events/${fake.event?.id}`)) {
        expect(new Headers(init.headers).get('if-match')).toBe(
          missingStatus === 0 ? '"v1"' : '"v2"',
        );
        deleted = true;
        fake.event = { id: fake.event?.id };
        return new Response(null, { status: 204 });
      }
      throw new Error('unexpected request');
    };
    try {
      const run = runInboundCommand(
        [
          '--live-inbound-synthetic',
          '--credentials',
          credentials,
          '--client-id',
          clientId,
          '--project',
          project,
          '--email',
          'fixture@example.test',
          '--subject-file',
          subjectFile,
        ],
        {
          home,
          repo,
          onStage: (stage) => stages.push(stage),
          onPullDiagnostic: (phase, reason) => diagnostics.push(`${phase}_${reason}`),
          transport: () => transport,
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
        },
      );
      if ([0, 1, 2].includes(missingStatus)) {
        await expect(run).rejects.toThrow('inbound smoke deferred');
        expect(deleted).toBe(true);
        expect(stages.at(-1)).toBe('PULL');
        expect(diagnostics.at(-1)).toBe(
          `${missingStatus === 0 ? 'INITIAL' : missingStatus === 1 ? 'UPDATE' : 'CANCEL'}_ADAPTER_DEFERRED`,
        );
        return;
      }
      await expect(run).resolves.toBe(2);
      expect(deleted).toBe(true);
      expect(fake.request).toHaveBeenCalledTimes(18);
      expect(
        fake.request.mock.calls.every(([url]) => !String(url).includes('/events/historic-')),
      ).toBe(true);
      expect(stages).toContain('LEDGER');
      expect(stages).toContain('WRITE');
      expect(stages).toContain('PULL');
      expect(fixtures).toHaveLength(2);
      expect(fixtures[0]).toMatchObject({
        start: { dateTime: '2026-12-03T10:00:00Z' },
        end: { dateTime: '2026-12-03T11:00:00Z' },
      });
      expect(fixtures[1]).toMatchObject({
        start: { date: '2026-12-01' },
        end: { date: '2026-12-03' },
      });
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  },
);
