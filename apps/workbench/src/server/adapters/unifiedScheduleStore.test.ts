import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { serializeEvent, validateEventInput } from '../../core/schedule/event.js';
import { createScheduleRoutes } from '../routes/schedule.js';
import { ServerJournalStore } from './journalStore.js';
import { UnifiedScheduleStore } from './unifiedScheduleStore.js';

const ID = '01ARZ3NDEKTSV4RRFFQ69G5FAV';
const ID2 = '01ARZ3NDEKTSV4RRFFQ69G5FAW';
const event = {
  id: ID,
  ...validateEventInput({
    title: '회의',
    date: '2026-12-01',
    endDate: '2026-12-03',
    time: '09:00',
    endTime: '10:00',
    notes: '메모',
    repeat: { freq: 'daily', interval: 1 },
    completed: ['2026-12-02'],
  }),
};

async function fixture() {
  const root = await mkdtemp(path.join(tmpdir(), 'unified-schedule-'));
  await mkdir(path.join(root, 'schedule'));
  return root;
}

describe('NOR-258 isolated unified schedule store', () => {
  it('NOR-258 AC-22: durable conflicts survive restart and only the selected current conflict resolves', async () => {
    const root = await fixture();
    try {
      const store = new UnifiedScheduleStore(root);
      await store.migrate();
      await store.runExclusive((tx) => tx.write(event));
      const before = await store.inspect(ID);
      if (!before) throw new Error('missing event');
      const app = createScheduleRoutes(store, { createId: () => ID2 });
      const edit = (title: string) =>
        app.request(`/api/schedule/events/${ID}`, {
          method: 'PUT',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            scope: 'all',
            occurrenceDate: '2026-12-01',
            event: { title, date: '2026-12-01' },
          }),
        });
      expect((await edit('local edit')).status).toBe(200);
      const remote = { ...event, title: 'remote edit' };
      await store.runExclusive(async (tx) => {
        expect(typeof tx.applyRemoteOrRecord).toBe('function');
        expect(await tx.applyRemoteOrRecord('conflict-1', ID, before.revision, remote)).toBe(
          'conflict',
        );
      });
      await store.runExclusive(async (tx) => {
        expect(await tx.applyRemoteOrRecord('conflict-1', ID, before.revision, remote)).toBe(
          'conflict',
        );
        expect(await tx.applyRemoteOrRecord('conflict-2', ID, before.revision, null)).toBe(
          'conflict',
        );
      });
      const restarted = new UnifiedScheduleStore(root);
      expect(await restarted.readConflict('conflict-1')).toMatchObject({
        id: ID,
        local: { title: 'local edit' },
        resolution: null,
      });
      expect(await restarted.readConflict('conflict-2')).toMatchObject({ id: ID, remote: null });
      await expect(
        restarted.runExclusive((tx) =>
          tx.applyRemoteOrRecord('conflict-1', ID, before.revision, null),
        ),
      ).rejects.toThrow();
      expect((await edit('newer local')).status).toBe(200);
      expect(await restarted.readConflict('conflict-1')).toMatchObject({
        local: { title: 'local edit' },
      });
      expect(await restarted.runExclusive((tx) => tx.resolveConflict('conflict-1', 'remote'))).toBe(
        'stale',
      );
      expect(await restarted.read(ID)).toMatchObject({ title: 'newer local' });
      await restarted.runExclusive((tx) =>
        tx.applyRemoteOrRecord('conflict-3', ID, before.revision, null),
      );
      expect(await restarted.runExclusive((tx) => tx.resolveConflict('conflict-3', 'remote'))).toBe(
        'resolved',
      );
      expect(await restarted.read(ID)).toBeNull();
      expect(await restarted.runExclusive((tx) => tx.resolveConflict('conflict-3', 'remote'))).toBe(
        'resolved',
      );
      await expect(
        restarted.runExclusive((tx) => tx.resolveConflict('conflict-3', 'local')),
      ).rejects.toThrow();
      expect(await restarted.readConflict('conflict-2')).toMatchObject({ resolution: null });
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
  it('NOR-258 AC-22: local deletion can be resolved with a remote edit and applied retries do not duplicate it', async () => {
    const root = await fixture();
    try {
      const store = new UnifiedScheduleStore(root);
      await store.migrate();
      await store.runExclusive((tx) => tx.write(event));
      const before = await store.inspect(ID);
      if (!before) throw new Error('missing event');
      const app = createScheduleRoutes(store, { createId: () => ID2 });
      expect(
        (
          await app.request(`/api/schedule/events/${ID}?scope=all&date=2026-12-01`, {
            method: 'DELETE',
          })
        ).status,
      ).toBe(204);
      const remote = { ...event, title: 'remote survives' };
      expect(
        await store.runExclusive((tx) =>
          tx.applyRemoteOrRecord('delete-conflict', ID, before.revision, remote),
        ),
      ).toBe('conflict');
      expect(
        await new UnifiedScheduleStore(root).runExclusive((tx) =>
          tx.resolveConflict('delete-conflict', 'remote'),
        ),
      ).toBe('resolved');
      expect(await store.read(ID)).toMatchObject({ title: 'remote survives' });
      const current = await store.inspect(ID);
      if (!current) throw new Error('missing restored event');
      expect(
        await store.runExclusive((tx) =>
          tx.applyRemoteOrRecord('successful-change', ID, current.revision, remote),
        ),
      ).toBe('applied');
      expect(
        await store.runExclusive((tx) =>
          tx.applyRemoteOrRecord('successful-change', ID, current.revision, remote),
        ),
      ).toBe('applied');
      expect((await store.inspect(ID))?.revision).toBe(current.revision + 1);
      expect(await store.readConflict('successful-change')).toBeNull();
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
  it('NOR-258 AC-22: an API edit prevents a stale mock remote delete from overwriting it', async () => {
    const root = await fixture();
    try {
      const store = new UnifiedScheduleStore(root);
      await store.migrate();
      await store.runExclusive((tx) => tx.write(event));
      const before = await store.inspect(ID);
      if (!before) throw new Error('missing event');
      const app = createScheduleRoutes(store, { createId: () => ID2 });
      const response = await app.request(`/api/schedule/events/${ID}`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          scope: 'all',
          occurrenceDate: '2026-12-01',
          event: { title: 'local edit', date: '2026-12-01' },
        }),
      });
      expect(response.status).toBe(200);
      const applied = await store.runExclusive(async (tx) => {
        expect(typeof tx.applyRemoteIfRevision).toBe('function');
        return tx.applyRemoteIfRevision(ID, before.revision, null);
      });
      expect(applied).toBe(false);
      expect(await store.read(ID)).toMatchObject({ title: 'local edit' });
      expect((await store.list()).events).toHaveLength(1);
      const current = await store.inspect(ID);
      if (!current) throw new Error('missing edited event');
      expect(
        await store.runExclusive((tx) =>
          tx.applyRemoteIfRevision(ID, current.revision, { ...event, title: 'remote edit' }),
        ),
      ).toBe(true);
      expect(await store.read(ID)).toMatchObject({ title: 'remote edit' });
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
  it('NOR-258 AC-19: migration is idempotent and preserves Markdown and all event fields', async () => {
    const root = await fixture();
    try {
      const markdown = serializeEvent(event);
      await writeFile(path.join(root, 'schedule', `${ID}.md`), markdown);
      const store = new UnifiedScheduleStore(root);
      expect(await store.migrate()).toBe(1);
      expect(await new UnifiedScheduleStore(root).migrate()).toBe(1);
      expect(await readFile(path.join(root, 'schedule', `${ID}.md`), 'utf8')).toBe(markdown);
      expect(await store.read(ID)).toEqual(event);
      expect(await store.exportMarkdown()).toEqual({ [ID]: markdown });
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
  it('NOR-258 AC-19: symlinked legacy events fail without writing state', async () => {
    const root = await fixture();
    try {
      await writeFile(path.join(root, 'source.md'), serializeEvent(event));
      await symlink(path.join(root, 'source.md'), path.join(root, 'schedule', `${ID}.md`));
      await expect(new UnifiedScheduleStore(root).migrate()).rejects.toThrow();
      await expect(readFile(path.join(root, 'schedule', 'state-v2.json'))).rejects.toThrow();
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
  it('NOR-258 AC-19: invalid existing state fails closed instead of reimporting legacy data', async () => {
    const root = await fixture();
    try {
      await writeFile(path.join(root, 'schedule', `${ID}.md`), serializeEvent(event));
      await writeFile(path.join(root, 'schedule', 'state-v2.json'), '{broken');
      await expect(new UnifiedScheduleStore(root).migrate()).rejects.toThrow();
      expect(await readFile(path.join(root, 'schedule', 'state-v2.json'), 'utf8')).toBe('{broken');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
  it('NOR-258 AC-19: invalid UTF-8 cannot be silently rewritten during migration', async () => {
    const root = await fixture();
    try {
      await writeFile(
        path.join(root, 'schedule', `${ID}.md`),
        Buffer.concat([Buffer.from(serializeEvent(event)), Buffer.from([255])]),
      );
      await expect(new UnifiedScheduleStore(root).migrate()).rejects.toThrow();
      await expect(readFile(path.join(root, 'schedule', 'state-v2.json'))).rejects.toThrow();
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
  it('NOR-258 AC-19: rejects a state path that is a symlink', async () => {
    const root = await fixture();
    try {
      await writeFile(path.join(root, 'target.json'), '{"format":2,"generation":0,"entries":{}}');
      await symlink(path.join(root, 'target.json'), path.join(root, 'schedule', 'state-v2.json'));
      await expect(new UnifiedScheduleStore(root).migrate()).rejects.toThrow();
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
  it('NOR-258 AC-20: atomic state contains revision pending and tombstone and rolls back callback failure', async () => {
    const root = await fixture();
    try {
      const store = new UnifiedScheduleStore(root);
      await store.migrate();
      await store.runExclusive(async (tx) => {
        await tx.write(event);
        await tx.setPending(ID, 'update');
      });
      const before = await store.inspect(ID);
      expect(before).toMatchObject({ revision: 1, pending: 'update', deleted: false });
      await expect(
        store.runExclusive(async (tx) => {
          await tx.remove(ID);
          throw new Error('interrupted');
        }),
      ).rejects.toThrow('interrupted');
      expect(await new UnifiedScheduleStore(root).inspect(ID)).toEqual(before);
      await store.runExclusive(async (tx) => {
        await tx.remove(ID);
        await tx.setPending(ID, 'delete');
      });
      expect(await store.read(ID)).toBeNull();
      expect(await new UnifiedScheduleStore(root).inspect(ID)).toMatchObject({
        revision: 2,
        pending: 'delete',
        deleted: true,
      });
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
  it('NOR-258 AC-20: mock remote mapping and pending delete survive restart together', async () => {
    const root = await fixture();
    try {
      const store = new UnifiedScheduleStore(root);
      await store.migrate();
      const mockProvider = { id: 'remote-test', etag: '"version-test"', base: 'snapshot-test' };
      await store.runExclusive(async (tx) => {
        await tx.write(event);
        await tx.setSync(ID, mockProvider);
      });
      await store.runExclusive(async (tx) => {
        await tx.remove(ID);
        await tx.setPending(ID, 'delete');
      });
      expect(await new UnifiedScheduleStore(root).inspect(ID)).toMatchObject({
        deleted: true,
        pending: 'delete',
        sync: mockProvider,
      });
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
  it('NOR-258 AC-20: tombstone cannot be silently replaced by reusing its ID', async () => {
    const root = await fixture();
    try {
      const store = new UnifiedScheduleStore(root);
      await store.migrate();
      await store.runExclusive(async (tx) => {
        await tx.write(event);
        await tx.setSync(ID, { id: 'remote-test', etag: '"version-test"', base: 'snapshot-test' });
        await tx.setPending(ID, 'update');
      });
      await store.runExclusive((tx) => tx.remove(ID));
      await expect(store.runExclusive((tx) => tx.write(event))).rejects.toThrow();
      expect(await store.inspect(ID)).toMatchObject({ deleted: true, revision: 2 });
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
  it('NOR-258 AC-21: the single state file can be copied and restored without legacy files', async () => {
    const root = await fixture();
    const restored = await fixture();
    try {
      const store = new UnifiedScheduleStore(root);
      await store.migrate();
      await store.runExclusive(async (tx) => {
        await tx.write(event);
        await tx.setSync(ID, { id: 'remote-test', etag: '"version-test"', base: 'snapshot-test' });
        await tx.setPending(ID, 'update');
      });
      await writeFile(
        path.join(restored, 'schedule', 'state-v2.json'),
        await readFile(path.join(root, 'schedule', 'state-v2.json')),
      );
      expect(await new UnifiedScheduleStore(restored).read(ID)).toEqual(event);
      expect(await new UnifiedScheduleStore(restored).exportMarkdown()).toEqual({
        [ID]: serializeEvent(event),
      });
      expect(await new UnifiedScheduleStore(restored).inspect(ID)).toMatchObject({
        pending: 'update',
        sync: { id: 'remote-test' },
      });
      await store.runExclusive(async (tx) => {
        await tx.remove(ID);
        await tx.setPending(ID, 'delete');
      });
      await writeFile(
        path.join(restored, 'schedule', 'state-v2.json'),
        await readFile(path.join(root, 'schedule', 'state-v2.json')),
      );
      expect(await new UnifiedScheduleStore(restored).inspect(ID)).toMatchObject({
        deleted: true,
        pending: 'delete',
        sync: { id: 'remote-test' },
      });
    } finally {
      await rm(root, { recursive: true, force: true });
      await rm(restored, { recursive: true, force: true });
    }
  });
  it('NOR-258 AC-21: existing API handles recurrence, completion, deletion and journal conversion', async () => {
    const root = await fixture();
    try {
      const store = new UnifiedScheduleStore(root);
      await store.migrate();
      const ids = [ID, ID2];
      const app = createScheduleRoutes(store, {
        createId: () => ids.shift() ?? 'invalid',
        journal: new ServerJournalStore(root),
      });
      const send = (method: string, url: string, body?: unknown) =>
        app.request(url, {
          method,
          headers: { 'content-type': 'application/json' },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        });
      expect(
        (
          await send('POST', '/api/schedule/events', {
            title: 'weekly',
            date: '2026-12-01',
            repeat: { freq: 'weekly', interval: 1 },
          })
        ).status,
      ).toBe(201);
      const occurrences = (await (
        await send('GET', '/api/schedule?from=2026-12-01&to=2026-12-08')
      ).json()) as { occurrences: { date: string }[] };
      expect(occurrences.occurrences.map((value) => value.date)).toEqual([
        '2026-12-01',
        '2026-12-08',
      ]);
      expect(
        (
          await send('POST', `/api/schedule/events/${ID}/completion`, {
            date: '2026-12-01',
            completed: true,
          })
        ).status,
      ).toBe(200);
      expect(
        (await send('DELETE', `/api/schedule/events/${ID}?scope=all&date=2026-12-01`)).status,
      ).toBe(204);
      expect((await send('GET', `/api/schedule/events/${ID}`)).status).toBe(404);
      const journal = path.join(root, 'journal', '2026', '12', '2026-12-01.md');
      await mkdir(path.dirname(journal), { recursive: true });
      const bullet = '01J5AR7W6M3Q9N8K2T4V1X0ZBC';
      await writeFile(
        journal,
        `---\ntitle: 2026-12-01\nkind: journal\ncreatedAt: 2026-12-01\nupdatedAt: 2026-12-01\ndate: 2026-12-01\n---\n# 2026-12-01\n\n- ○ 회의 <!-- wb:id=${bullet} -->\n`,
      );
      expect((await send('POST', `/api/days/2026-12-01/bullets/${bullet}/schedule`)).status).toBe(
        201,
      );
      expect(await store.read(ID2)).toMatchObject({ id: ID2, title: '회의', date: '2026-12-01' });
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
  it('NOR-258 AC-21: recurring occurrence split commits both events in one state', async () => {
    const root = await fixture();
    try {
      const store = new UnifiedScheduleStore(root);
      await store.migrate();
      const ids = [ID, ID2];
      const app = createScheduleRoutes(store, { createId: () => ids.shift() ?? 'invalid' });
      const send = (method: string, url: string, body?: unknown) =>
        app.request(url, {
          method,
          headers: { 'content-type': 'application/json' },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        });
      const recurring = {
        title: 'weekly',
        date: '2026-12-01',
        repeat: { freq: 'weekly', interval: 1 },
      };
      expect((await send('POST', '/api/schedule/events', recurring)).status).toBe(201);
      const edited = { ...recurring, title: 'moved', date: '2026-12-09' };
      expect(
        (
          await send('PUT', `/api/schedule/events/${ID}`, {
            scope: 'this',
            occurrenceDate: '2026-12-08',
            event: edited,
          })
        ).status,
      ).toBe(200);
      const result = (await (
        await send('GET', '/api/schedule?from=2026-12-01&to=2026-12-15')
      ).json()) as { occurrences: { date: string; title: string }[] };
      expect(result.occurrences.map((value) => `${value.date} ${value.title}`)).toEqual([
        '2026-12-01 weekly',
        '2026-12-09 moved',
        '2026-12-15 weekly',
      ]);
      expect((await new UnifiedScheduleStore(root).list()).events).toHaveLength(2);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
  it('NOR-258 AC-22: competing store cannot write while a transaction holds the guard', async () => {
    const root = await fixture();
    try {
      const store = new UnifiedScheduleStore(root);
      const other = new UnifiedScheduleStore(root);
      await store.migrate();
      await store.runExclusive(async (tx) => {
        await tx.write(event);
        await expect(
          other.runExclusive((second) => second.write({ ...event, id: ID2 })),
        ).rejects.toThrow();
      });
      expect((await store.list()).events.map((item) => item.id)).toEqual([ID]);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
  it('NOR-258 AC-22: SIGKILL before and after rename preserves a whole recoverable generation', async () => {
    const root = await fixture();
    try {
      const store = new UnifiedScheduleStore(root);
      await store.migrate();
      const script = fileURLToPath(new URL('./unifiedScheduleStore.fixture.mjs', import.meta.url));
      const run = (step: string) =>
        spawnSync(process.execPath, ['--import', 'tsx', script, root, step], {
          encoding: 'utf8',
          timeout: 5000,
        });
      expect(run('file-synced').signal).toBe('SIGKILL');
      expect(await new UnifiedScheduleStore(root).read(ID)).toBeNull();
      expect(run('renamed').signal).toBe('SIGKILL');
      expect(await new UnifiedScheduleStore(root).read(ID)).toMatchObject({
        id: ID,
        title: 'child',
      });
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }, 15000);
  it('NOR-258 AC-22: another process cannot update while the first owns the state lock', async () => {
    const root = await fixture();
    let child: ReturnType<typeof spawn> | undefined;
    try {
      const store = new UnifiedScheduleStore(root);
      await store.migrate();
      const script = fileURLToPath(new URL('./unifiedScheduleStore.fixture.mjs', import.meta.url));
      child = spawn(process.execPath, ['--import', 'tsx', script, root, 'hold'], {
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      if (!child.stdout) throw new Error('missing child output');
      const [ready] = await once(child.stdout, 'data');
      expect(String(ready)).toContain('LOCKED');
      await expect(store.runExclusive((tx) => tx.write(event))).rejects.toThrow();
      const ended = once(child, 'exit');
      child.kill('SIGKILL');
      await ended;
      await store.runExclusive((tx) => tx.write(event));
      expect(await store.read(ID)).toEqual(event);
    } finally {
      if (child && child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
      await rm(root, { recursive: true, force: true });
    }
  }, 15000);
});
