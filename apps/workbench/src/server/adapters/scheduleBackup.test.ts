import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import { serializeEvent, validateEventInput } from '../../core/schedule/event.js';
import { ServerScheduleStore } from './scheduleStore.js';
import { UnifiedScheduleStore } from './unifiedScheduleStore.js';
import { ServerFileStore } from './fileStore.js';
import { createApp } from '../app.js';

const ID = '01ARZ3NDEKTSV4RRFFQ69G5FAV';
const ID2 = '01ARZ3NDEKTSV4RRFFQ69G5FAW';
const event = { id: ID, ...validateEventInput({ title: 'legacy', date: '2026-12-01' }) };

it('NOR-258 AC-22: migration survives SIGKILL before and after commit and can be retried', async () => {
  const fixture = fileURLToPath(new URL('./scheduleBackup.fixture.mjs', import.meta.url));
  for (const step of ['file-synced', 'renamed']) {
    const root = await mkdtemp(path.join(tmpdir(), 'schedule-migrate-kill-'));
    try {
      await mkdir(path.join(root, 'schedule'));
      const markdown = serializeEvent(event);
      await writeFile(path.join(root, 'schedule', `${ID}.md`), markdown);
      const child = spawnSync(
        process.execPath,
        ['--import', 'tsx', fixture, root, 'migrate', step],
        { encoding: 'utf8', timeout: 5000 },
      );
      expect(child.signal).toBe('SIGKILL');
      expect(await readFile(path.join(root, 'schedule', `${ID}.md`), 'utf8')).toBe(markdown);
      expect(await new UnifiedScheduleStore(root).migrate()).toBe(1);
      expect(await new UnifiedScheduleStore(root).read(ID)).toEqual(event);
      expect(await new UnifiedScheduleStore(root).migrate()).toBe(1);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }
}, 15000);

it('NOR-258 AC-22: restore survives SIGKILL and exposes only complete state', async () => {
  const source = await mkdtemp(path.join(tmpdir(), 'schedule-restore-source-'));
  const fixture = fileURLToPath(new URL('./scheduleBackup.fixture.mjs', import.meta.url));
  try {
    const original = new UnifiedScheduleStore(source);
    await original.migrate();
    await original.runExclusive(async (tx) => {
      await tx.write(event);
      await tx.setPending(ID, 'update');
    });
    const backup = await original.exportBackup();
    const backupPath = path.join(source, 'backup.bin');
    await writeFile(backupPath, backup);
    for (const step of ['file-synced', 'renamed']) {
      const target = await mkdtemp(path.join(tmpdir(), 'schedule-restore-kill-'));
      try {
        const child = spawnSync(
          process.execPath,
          ['--import', 'tsx', fixture, target, 'restore', step, backupPath],
          { encoding: 'utf8', timeout: 5000 },
        );
        expect(child.signal).toBe('SIGKILL');
        const restored = new UnifiedScheduleStore(target);
        if (step === 'file-synced') await restored.restoreBackup(backup);
        else await expect(restored.restoreBackup(backup)).rejects.toThrow();
        expect(await restored.read(ID)).toEqual(event);
        expect(await restored.inspect(ID)).toMatchObject({ pending: 'update' });
      } finally {
        await rm(target, { recursive: true, force: true });
      }
    }
  } finally {
    await rm(source, { recursive: true, force: true });
  }
}, 15000);

it('NOR-258 AC-22: backup cannot race a state writer', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'schedule-backup-lock-'));
  try {
    const store = new UnifiedScheduleStore(root);
    await store.migrate();
    await store.runExclusive(async (tx) => {
      await tx.write(event);
      await expect(new UnifiedScheduleStore(root).exportBackup()).rejects.toThrow();
    });
    const target = await mkdtemp(path.join(tmpdir(), 'schedule-backup-copy-'));
    try {
      const restored = new UnifiedScheduleStore(target);
      await restored.restoreBackup(await store.exportBackup());
      expect(await restored.read(ID)).toEqual(event);
    } finally {
      await rm(target, { recursive: true, force: true });
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it('NOR-258 AC-21: validated backup restores conflicts, pending, tombstones, cursor and Markdown', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'schedule-backup-source-'));
  const target = await mkdtemp(path.join(tmpdir(), 'schedule-backup-target-'));
  try {
    await mkdir(path.join(root, 'schedule'));
    const legacy = serializeEvent(event);
    await writeFile(path.join(root, 'schedule', `${ID}.md`), legacy);
    const store = new UnifiedScheduleStore(root);
    expect(await store.migrate()).toBe(1);
    expect(await store.migrate()).toBe(1);
    await store.runExclusive(async (tx) => {
      await tx.write({ ...event, title: 'local' });
      await tx.setSync(ID, { id: 'remote-id', etag: '"v1"', base: 'synthetic-base' });
      await tx.setPending(ID, 'update');
      expect(await tx.applyRemoteOrRecord('conflict-1', ID, 0, { ...event, title: 'remote' })).toBe(
        'conflict',
      );
      await tx.write({ ...event, id: ID2, title: 'deleted' });
      await tx.remove(ID2);
      await tx.setPending(ID2, 'delete');
      await tx.setGoogleBinding({
        calendarId: 'test-calendar',
        remoteId: 'remote-id',
        localId: ID,
        revision: 1,
        deleted: false,
      });
      await tx.setGoogleCursor('test-calendar', 'cursor-test');
    });
    expect(typeof store.exportBackup).toBe('function');
    const backup = await store.exportBackup();
    const restored = new UnifiedScheduleStore(target);
    await restored.restoreBackup(backup);
    expect(await restored.exportBackup()).toEqual(backup);
    expect(await restored.read(ID)).toMatchObject({ title: 'local' });
    const app = createApp(
      new ServerFileStore(target),
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      restored,
    );
    expect(await (await app.request(`/api/schedule/events/${ID}`)).json()).toMatchObject({
      title: 'local',
    });
    expect((await app.request(`/api/schedule/events/${ID2}`)).status).toBe(404);
    expect(await restored.readConflict('conflict-1')).toMatchObject({
      local: { title: 'local' },
      remote: { title: 'remote' },
      resolution: null,
    });
    expect(await restored.inspect(ID)).toMatchObject({ pending: 'update' });
    expect(await restored.inspect(ID2)).toMatchObject({ deleted: true, pending: 'delete' });
    expect(await restored.getGoogleCursor('test-calendar')).toBe('cursor-test');
    expect((await restored.exportMarkdown())[ID]).toContain('local');
    expect(await readFile(path.join(root, 'schedule', `${ID}.md`), 'utf8')).toBe(legacy);
    await expect(restored.restoreBackup(backup)).rejects.toThrow();
    expect(await restored.exportBackup()).toEqual(backup);
    await expect(
      new ServerScheduleStore(target).runExclusive((tx) => tx.write(event)),
    ).rejects.toThrow();
    expect(await restored.runExclusive((tx) => tx.resolveConflict('conflict-1', 'local'))).toBe(
      'resolved',
    );
    expect(await restored.inspect(ID)).toMatchObject({ pending: 'update' });
    expect(await restored.inspect(ID2)).toMatchObject({ deleted: true, pending: 'delete' });
  } finally {
    await rm(root, { recursive: true, force: true });
    await rm(target, { recursive: true, force: true });
  }
});

it('NOR-258 AC-21: invalid backup is rejected without creating state', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'schedule-invalid-backup-'));
  try {
    const store = new UnifiedScheduleStore(root);
    await expect(store.restoreBackup(Buffer.from('{broken'))).rejects.toThrow();
    await expect(readFile(path.join(root, 'schedule', 'state-v2.json'))).rejects.toThrow();
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
