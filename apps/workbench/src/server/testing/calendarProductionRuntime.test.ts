import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { createGoogleCredentials } from '../adapters/googleCredentials.js';
import { UnifiedScheduleStore } from '../adapters/unifiedScheduleStore.js';
import { createSmokeEvidence } from '../../tools/calendarSmokeEvidence.js';
import { createProductionCalendarRuntime } from '../adapters/googleProductionRuntime.js';

it.each(['valid', 'wrong-subject'] as const)(
  'GH-208 AC-4 composes production receipt and verified sync: %s',
  async (mode) => {
    const root = await mkdtemp(join(homedir(), '.gh208-runtime-'));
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
      await new UnifiedScheduleStore(workspace).migrate();
      let release = () => {};
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      const fetch = vi.fn(async (url: string, _init?: RequestInit) => {
        if (url === 'https://oauth2.googleapis.com/token') {
          if (mode === 'valid') await gate;
          return Response.json({ access_token: 'token', token_type: 'Bearer', expires_in: 3600 });
        }
        if (url === 'https://openidconnect.googleapis.com/v1/userinfo')
          return Response.json({ sub: mode === 'valid' ? '123456789' : 'other' });
        if (url.endsWith('/calendars/fixture%40group.calendar.google.com'))
          return Response.json({ id: 'fixture@group.calendar.google.com' });
        if (url.includes('/events?')) return Response.json({ items: [], nextSyncToken: 'cursor' });
        throw new Error('unexpected request');
      });
      const runtime = await createProductionCalendarRuntime(
        { ...profileInput, workspace, timeZone: 'Asia/Seoul' },
        { fetch, now: () => 1000, createId: () => '01ARZ3NDEKTSV4RRFFQ69G5FAV' },
      );
      if (mode === 'valid') {
        const first = runtime.sync();
        await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
        const rival = await createProductionCalendarRuntime(
          { ...profileInput, workspace, timeZone: 'Asia/Seoul' },
          { fetch, now: () => 1000, createId: () => '01ARZ3NDEKTSV4RRFFQ69G5FAV' },
        );
        const second = rival.sync();
        const combined = Promise.allSettled([first, second]);
        await new Promise((resolve) => setTimeout(resolve, 100));
        const callsBeforeRelease = fetch.mock.calls.length;
        release();
        const outcomes = await combined;
        expect(callsBeforeRelease).toBe(1);
        expect(outcomes[0]).toMatchObject({ status: 'fulfilled', value: { sent: 0, deferred: 0 } });
        expect(outcomes[1]).toMatchObject({ status: 'rejected' });
        expect(fetch.mock.calls.some(([url]) => url.includes('/events?'))).toBe(true);
      } else {
        await expect(runtime.sync()).rejects.toThrow();
        expect(fetch.mock.calls.some(([url]) => url.includes('/calendar/v3/'))).toBe(false);
      }
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  },
);
