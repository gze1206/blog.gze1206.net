import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { serializeEvent, validateEventInput } from '../../core/schedule/event.js';
import { ServerScheduleStore } from './scheduleStore.js';
import { UnifiedScheduleStore } from './unifiedScheduleStore.js';

const ID = '01ARZ3NDEKTSV4RRFFQ69G5FAV';
const ID2 = '01ARZ3NDEKTSV4RRFFQ69G5FAW';
const event = { id: ID, ...validateEventInput({ title: 'legacy', date: '2026-12-01' }) };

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
