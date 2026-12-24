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
  ['local', 'edit'],
  ['remote', 'edit'],
  ['local', 'delete'],
  ['remote', 'delete'],
] as const)(
  'GH-208 AC-4 preserves and resolves concurrent changes: %s %s',
  async (choice, mode) => {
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
      const store = new UnifiedScheduleStore(workspace, undefined, false, true);
      await store.migrate();
      const id = '01ARZ3NDEKTSV4RRFFQ69G5FAV';
      await store.runExclusive((tx) =>
        tx.write({
          id,
          ...validateEventInput({
            title: 'local',
            date: '2026-12-01',
          }),
        }),
      );
      let remote: Record<string, unknown> | null = null;
      let cursor = 0;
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
          return Response.json(remote);
        }
        if (method === 'PATCH' && remote) {
          remote = { ...remote, ...(JSON.parse(String(init?.body)) as object), etag: '"v3"' };
          if (remote.location === null) delete remote.location;
          return Response.json(remote);
        }
        if (method === 'DELETE' && remote) {
          remote = { id: remote.id, status: 'cancelled' };
          return new Response(null, { status: 204 });
        }
        if (method === 'GET' && url.includes('?'))
          return Response.json({
            items: remote ? [remote] : [],
            nextSyncToken: `cursor-${++cursor}`,
          });
        if (method === 'GET' && remote) return Response.json(remote);
        throw new Error('unexpected request');
      };
      const runtime = await createProductionCalendarRuntime(
        { ...profileInput, workspace, timeZone: 'Asia/Seoul' },
        { fetch, now: () => 1000, createId: () => id },
      );
      expect(await runtime.sync()).toEqual({ sent: 1, deferred: 0 });
      if (!remote) throw new Error('fixture not created');
      await store.runExclusive(async (tx) => {
        const event = await tx.read(id);
        if (!event) throw new Error('missing local');
        if (mode === 'delete') await tx.remove(id);
        else await tx.write({ ...event, title: 'local edit' });
      });
      remote = { ...(remote as Record<string, unknown>), summary: 'remote edit', etag: '"v2"' };
      expect(await runtime.sync()).toEqual({ sent: 0, deferred: 1 });
      const ids = await store.listGoogleConflictIds('fixture@group.calendar.google.com');
      expect(ids).toHaveLength(1);
      const conflictId = ids[0];
      if (!conflictId) throw new Error('missing conflict');
      const conflict = await store.readConflict(conflictId);
      expect(conflict?.local?.title ?? null).toBe(mode === 'delete' ? null : 'local edit');
      expect(conflict?.remote?.title).toBe('remote edit');
      if (mode === 'edit')
        await expect(
          store.runExclusive(async (tx) => {
            const event = await tx.read(id);
            if (!event) throw new Error('missing event');
            await tx.write({ ...event, title: 'unexpected edit' });
          }),
        ).rejects.toThrow();
      if (mode === 'edit')
        await expect(store.runExclusive((tx) => tx.remove(id))).rejects.toThrow();
      expect(await runtime.resolve(conflictId, choice)).toBe('resolved');
      expect((await store.read(id))?.title ?? null).toBe(
        choice === 'remote' ? 'remote edit' : mode === 'delete' ? null : 'local edit',
      );
      if (choice === 'local') {
        expect(await runtime.sync()).toEqual({ sent: 1, deferred: 0 });
        if (mode === 'delete') expect((remote as Record<string, unknown>).status).toBe('cancelled');
        else expect((remote as Record<string, unknown>).summary).toBe('local edit');
      }
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  },
);
