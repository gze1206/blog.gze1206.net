import { chmod, mkdtemp, mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { UnifiedScheduleStore } from './unifiedScheduleStore.js';
import { prepareScheduleTransition } from './scheduleTransition.js';
import {
  snapshotSchedule,
  restoreSchedule,
  restoreScheduleNew,
  assertSnapshotSize,
} from './scheduleSnapshot.js';
import { createScheduleStoreForStartup } from './scheduleStartup.js';
import { validateEventInput } from '../../core/schedule/event.js';

it('GH-208 AC-3 restores an offline unified snapshot without overwriting existing state', async () => {
  const root = await mkdtemp(join(tmpdir(), 'gh208-restore-root-'));
  const privateDir = await mkdtemp(join(tmpdir(), 'gh208-restore-backup-'));
  const backup = join(privateDir, 'original');
  const snapshot = join(privateDir, 'snapshot.json');
  const id = '01ARZ3NDEKTSV4RRFFQ69G5FAV';
  try {
    await mkdir(join(root, 'schedule'));
    await prepareScheduleTransition(root, backup);
    const store = new UnifiedScheduleStore(root);
    await store.runExclusive((tx) =>
      tx.write({ id, ...validateEventInput({ title: 'saved', date: '2026-12-01' }) }),
    );
    await snapshotSchedule(root, snapshot);
    await expect(snapshotSchedule(root, snapshot)).rejects.toThrow();
    await expect(restoreSchedule(root, snapshot)).rejects.toThrow();
    await rm(join(root, 'schedule', 'state-v2.json'));
    await restoreSchedule(root, snapshot);
    expect(await (await createScheduleStoreForStartup(root, false)).read(id)).toMatchObject({
      title: 'saved',
    });
    await expect(createScheduleStoreForStartup(root, true)).rejects.toThrow();
    await expect(store.runExclusive((tx) => tx.remove(id))).rejects.toThrow();
  } finally {
    await rm(root, { recursive: true, force: true });
    await rm(privateDir, { recursive: true, force: true });
  }
});

it('GH-208 AC-3 rejects a snapshot from a different transitioned workspace', async () => {
  const first = await mkdtemp(join(tmpdir(), 'gh208-restore-first-'));
  const second = await mkdtemp(join(tmpdir(), 'gh208-restore-second-'));
  const privateDir = await mkdtemp(join(tmpdir(), 'gh208-restore-private-'));
  try {
    await mkdir(join(first, 'schedule'));
    await mkdir(join(second, 'schedule'));
    await prepareScheduleTransition(first, join(privateDir, 'first'));
    await prepareScheduleTransition(second, join(privateDir, 'second'));
    const snapshot = join(privateDir, 'snapshot.json');
    await snapshotSchedule(first, snapshot);
    await rm(join(second, 'schedule', 'state-v2.json'));
    await expect(restoreSchedule(second, snapshot)).rejects.toThrow();
  } finally {
    await rm(first, { recursive: true, force: true });
    await rm(second, { recursive: true, force: true });
    await rm(privateDir, { recursive: true, force: true });
  }
});

it('GH-208 AC-3 applies the same size limit to snapshot writes and reads', () => {
  expect(() => assertSnapshotSize(50_000_000)).not.toThrow();
  expect(() => assertSnapshotSize(50_000_001)).toThrow();
});

it('GH-208 AC-3 rejects a private backup directory under a replaceable ancestor', async () => {
  const root = await mkdtemp(join(tmpdir(), 'gh208-protected-root-'));
  const parent = await mkdtemp(join(tmpdir(), 'gh208-protected-parent-'));
  try {
    await mkdir(join(root, 'schedule'));
    const unsafe = join(parent, 'unsafe');
    await mkdir(unsafe);
    await chmod(unsafe, 0o777);
    const privateDir = join(unsafe, 'private');
    await mkdir(privateDir, { mode: 0o700 });
    await expect(prepareScheduleTransition(root, join(privateDir, 'first'))).rejects.toThrow();
  } finally {
    await rm(root, { recursive: true, force: true });
    await rm(parent, { recursive: true, force: true });
  }
});
it('GH-208 AC-3 restores a complete snapshot into an empty relocated workspace with sync disabled', async () => {
  const first = await mkdtemp(join(tmpdir(), 'gh208-origin-'));
  const second = await mkdtemp(join(tmpdir(), 'gh208-relocated-'));
  const privateDir = await mkdtemp(join(tmpdir(), 'gh208-relocated-backup-'));
  const id = '01ARZ3NDEKTSV4RRFFQ69G5FAV';
  try {
    await mkdir(join(first, 'schedule'));
    await prepareScheduleTransition(first, join(privateDir, 'original'));
    await new UnifiedScheduleStore(first).runExclusive((tx) =>
      tx.write({ id, ...validateEventInput({ title: 'saved', date: '2026-12-01' }) }),
    );
    const snapshot = join(privateDir, 'snapshot.json');
    await snapshotSchedule(first, snapshot);
    await restoreScheduleNew(second, snapshot);
    expect(await (await createScheduleStoreForStartup(second, false)).read(id)).toMatchObject({
      title: 'saved',
    });
    await expect(createScheduleStoreForStartup(second, true)).rejects.toThrow();
    await expect(restoreScheduleNew(second, snapshot)).rejects.toThrow();
  } finally {
    await rm(first, { recursive: true, force: true });
    await rm(second, { recursive: true, force: true });
    await rm(privateDir, { recursive: true, force: true });
  }
});
