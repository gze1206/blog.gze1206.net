import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { createGoogleCredentials } from '../adapters/googleCredentials.js';
import { UnifiedScheduleStore } from '../adapters/unifiedScheduleStore.js';
import { prepareScheduleTransition } from '../adapters/scheduleTransition.js';
import { snapshotSchedule, restoreSchedule } from '../adapters/scheduleSnapshot.js';
import { createScheduleStoreForStartup } from '../adapters/scheduleStartup.js';
import { validateEventInput } from '../../core/schedule/event.js';
import { createSmokeEvidence } from '../../tools/calendarSmokeEvidence.js';
import { createProductionCalendarRuntime } from '../adapters/googleProductionRuntime.js';

it.each([
  'clean',
  'dirty',
  'wrong-subject',
  'linked-update',
  'linked-delete',
  'expired',
  'failure',
  'pending',
  'missing',
] as const)(
  'GH-208 AC-3 reconciles a restored snapshot without Google writes: %s',
  async (mode) => {
    const root = await mkdtemp(join(homedir(), '.gh208-reconcile-'));
    try {
      const home = join(root, 'home');
      const repo = join(root, 'repo');
      const workspace = join(root, 'workspace');
      const backups = join(root, 'backups');
      for (const dir of [home, repo, workspace, backups]) await mkdir(dir, { mode: 0o700 });
      await mkdir(join(workspace, 'schedule'));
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
      await prepareScheduleTransition(workspace, join(backups, 'original'));
      const store = new UnifiedScheduleStore(workspace);
      if (mode === 'dirty')
        await store.runExclusive((tx) =>
          tx.write({
            id: '01ARZ3NDEKTSV4RRFFQ69G5FAV',
            ...validateEventInput({ title: 'local', date: '2026-12-01' }),
          }),
        );
      const linked = [
        'linked-update',
        'linked-delete',
        'expired',
        'failure',
        'pending',
        'missing',
      ].includes(mode);
      if (linked)
        await store.runExclusive(async (tx) => {
          const id = '01ARZ3NDEKTSV4RRFFQ69G5FAV';
          const event = validateEventInput({ title: 'local', date: '2026-12-10' });
          await tx.write({ id, ...event });
          await tx.setSync(id, {
            id: 'event123',
            etag: '"v0"',
            base: JSON.stringify({ title: event.title, date: event.date, notes: event.notes }),
          });
          const entry = await tx.inspect(id);
          if (!entry) throw new Error('missing fixture');
          await tx.setGoogleBinding({
            calendarId: 'fixture@group.calendar.google.com',
            remoteId: 'event123',
            localId: id,
            revision: entry.revision,
            deleted: false,
          });
          await tx.setGoogleCursor('fixture@group.calendar.google.com', 'old-cursor');
          if (mode === 'pending') await tx.setPending(id, 'update');
        });
      const snapshot = join(backups, 'snapshot.json');
      await snapshotSchedule(workspace, snapshot);
      await rm(join(workspace, 'schedule', 'state-v2.json'));
      await restoreSchedule(workspace, snapshot);
      let firstList = true;
      const fetch = vi.fn(async (url: string, init?: RequestInit) => {
        if (url === 'https://oauth2.googleapis.com/token')
          return Response.json({ access_token: 'token', token_type: 'Bearer', expires_in: 3600 });
        if (url === 'https://openidconnect.googleapis.com/v1/userinfo')
          return Response.json({ sub: mode === 'wrong-subject' ? 'other' : '123456789' });
        if (url.endsWith('/calendars/fixture%40group.calendar.google.com'))
          return Response.json({ id: 'fixture@group.calendar.google.com' });
        const event =
          mode === 'linked-delete'
            ? { id: 'event123', status: 'cancelled' }
            : {
                id: 'event123',
                etag: '"v1"',
                summary: 'remote',
                start: { date: '2026-12-10' },
                end: { date: '2026-12-11' },
              };
        if (url.includes('/events?') && (init?.method ?? 'GET') === 'GET') {
          if (
            firstList &&
            (mode === 'failure' ||
              (['expired', 'missing'].includes(mode) && url.includes('syncToken=')))
          ) {
            firstList = false;
            return new Response('', { status: mode === 'failure' ? 503 : 410 });
          }
          return Response.json({
            items: mode === 'missing' ? [] : [event],
            nextSyncToken: 'cursor',
          });
        }
        if (url.endsWith('/events/event123') && (init?.method ?? 'GET') === 'GET')
          return mode === 'missing' ? new Response('', { status: 404 }) : Response.json(event);
        throw new Error('unexpected request');
      });
      let runtime = await createProductionCalendarRuntime(
        { ...profileInput, workspace, timeZone: 'Asia/Seoul' },
        { fetch, now: () => 1000, createId: () => '01ARZ3NDEKTSV4RRFFQ69G5FAV' },
      );
      if (['clean', 'linked-update', 'linked-delete', 'expired', 'failure'].includes(mode)) {
        if (mode === 'failure') {
          await expect(runtime.reconcileRestored()).rejects.toThrow();
          runtime = await createProductionCalendarRuntime(
            { ...profileInput, workspace, timeZone: 'Asia/Seoul' },
            { fetch, now: () => 1000, createId: () => '01ARZ3NDEKTSV4RRFFQ69G5FAV' },
          );
        }
        await expect(runtime.reconcileRestored()).resolves.toBeUndefined();
        expect(await createScheduleStoreForStartup(workspace, true)).toBeInstanceOf(
          UnifiedScheduleStore,
        );
        expect((await store.list()).events.map((event) => event.title)).toEqual(
          mode === 'linked-delete' ? [] : ['remote'],
        );
      } else {
        await expect(runtime.reconcileRestored()).rejects.toThrow();
        await expect(createScheduleStoreForStartup(workspace, true)).rejects.toThrow();
      }
      expect(
        fetch.mock.calls.some(
          ([url, init]) =>
            url.includes('/events') && ['POST', 'PATCH', 'DELETE'].includes(init?.method ?? 'GET'),
        ),
      ).toBe(false);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  },
);
