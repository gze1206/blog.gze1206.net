import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { validateEventInput } from '../../core/schedule/event.js';
import { createGoogleCredentials } from '../adapters/googleCredentials.js';
import { UnifiedScheduleStore } from '../adapters/unifiedScheduleStore.js';
import { createSmokeEvidence } from '../../tools/calendarSmokeEvidence.js';
import { createProductionCalendarRuntime } from '../adapters/googleProductionRuntime.js';

it.each([
  'all-day',
  'timed',
  'lost-create',
  'minimal-deletion',
  'lost-delete',
  'lost-delete-404',
  'lost-delete-410',
] as const)(
  'GH-208 AC-4 synchronizes local create and remote edit and cancellation: %s',
  async (kind) => {
    const root = await mkdtemp(join(homedir(), '.gh208-cycle-'));
    try {
      const home = join(root, 'home');
      const repo = join(root, 'repo');
      const workspace = join(root, 'workspace');
      await mkdir(home, { mode: 0o700 });
      await mkdir(repo, { mode: 0o700 });
      await mkdir(workspace, { mode: 0o700 });
      const base = join(home, '.workbench-calendar-production');
      await mkdir(base, { mode: 0o700 });
      const profileInput = {
        home,
        repo,
        clientId: 'test.apps.googleusercontent.com',
        project: 'test-project',
        subject: '123456789',
      };
      const key = createHash('sha256')
        .update(`${profileInput.clientId}\0${profileInput.project}\0${profileInput.subject}`)
        .digest('hex');
      const profile = join(base, key);
      await mkdir(profile, { mode: 0o700 });
      await createGoogleCredentials(join(profile, 'credentials.json'), {
        clientId: profileInput.clientId,
        clientSecret: 'secret',
        refreshToken: 'refresh',
        subject: profileInput.subject,
      });
      const evidence = await createSmokeEvidence(profile);
      await evidence.beginCalendar();
      await evidence.confirmCalendar('fixture@group.calendar.google.com');
      const store = new UnifiedScheduleStore(workspace);
      await store.migrate();
      const id = '01ARZ3NDEKTSV4RRFFQ69G5FAV';
      await store.runExclusive((tx) =>
        tx.write({
          id,
          ...validateEventInput({
            title: 'local',
            date: '2026-12-01',
            ...(kind === 'timed' ? { time: '09:00', endTime: '10:00' } : {}),
          }),
        }),
      );
      let remote: Record<string, unknown> | null = null;
      let cursor = 0;
      let loseCreate = kind === 'lost-create';
      const methods: string[] = [];
      const fetch = async (url: string, init?: RequestInit) => {
        if (url === 'https://oauth2.googleapis.com/token')
          return Response.json({ access_token: 'token', token_type: 'Bearer', expires_in: 3600 });
        if (url === 'https://openidconnect.googleapis.com/v1/userinfo')
          return Response.json({ sub: '123456789' });
        if (url.endsWith('/calendars/fixture%40group.calendar.google.com'))
          return Response.json({ id: 'fixture@group.calendar.google.com' });
        const method = init?.method ?? 'GET';
        methods.push(method);
        if (method === 'POST') {
          remote = { ...(JSON.parse(String(init?.body)) as object), etag: '"v1"' };
          if (loseCreate) {
            loseCreate = false;
            throw new Error('simulated response loss');
          }
          return Response.json(remote);
        }
        if (method === 'DELETE' && kind.startsWith('lost-delete') && remote) {
          remote = { id: remote.id, status: 'cancelled' };
          throw new Error('response lost');
        }
        if (method === 'GET' && url.includes('?'))
          return Response.json({
            items: remote ? [remote] : [],
            nextSyncToken: `cursor-${++cursor}`,
          });
        if (
          method === 'GET' &&
          remote &&
          kind === 'minimal-deletion' &&
          Object.keys(remote).length === 1
        )
          return new Response('', { status: 404 });
        if (method === 'GET' && remote && remote.status === 'cancelled' && kind.endsWith('-404'))
          return new Response('', { status: 404 });
        if (method === 'GET' && remote && remote.status === 'cancelled' && kind.endsWith('-410'))
          return new Response('', { status: 410 });
        if (method === 'GET' && remote) return Response.json(remote);
        throw new Error('unexpected request');
      };
      let runtime = await createProductionCalendarRuntime(
        { ...profileInput, workspace, timeZone: 'Asia/Seoul' },
        { fetch, now: () => 1000, createId: () => id },
      );
      if (kind === 'lost-create') await expect(runtime.sync()).rejects.toThrow();
      expect(await runtime.sync()).toEqual({ sent: 1, deferred: 0 });
      if (!remote) throw new Error('fixture not created');
      remote = { ...(remote as Record<string, unknown>), summary: 'remote edit', etag: '"v2"' };
      expect(await runtime.sync()).toEqual({ sent: 0, deferred: 0 });
      expect((await store.read(id))?.title).toBe('remote edit');
      if (kind.startsWith('lost-delete')) {
        await store.runExclusive((tx) => tx.remove(id));
        await expect(runtime.sync()).rejects.toThrow();
        runtime = await createProductionCalendarRuntime(
          { ...profileInput, workspace, timeZone: 'Asia/Seoul' },
          { fetch, now: () => 1000, createId: () => id },
        );
        expect(await runtime.sync()).toEqual({ sent: 1, deferred: 0 });
        expect(await store.read(id)).toBeNull();
        expect(methods.filter((method) => method === 'DELETE')).toHaveLength(1);
        return;
      }
      remote =
        kind === 'minimal-deletion'
          ? { id: (remote as Record<string, unknown>).id }
          : { id: (remote as Record<string, unknown>).id, status: 'cancelled' };
      expect(await runtime.sync()).toEqual({ sent: 0, deferred: 0 });
      expect(await store.read(id)).toBeNull();
      expect(methods.filter((method) => method === 'POST')).toHaveLength(1);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  },
);
