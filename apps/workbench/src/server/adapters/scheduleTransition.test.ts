import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { cp, mkdtemp, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { serializeEvent, validateEventInput } from '../../core/schedule/event.js';
import { UnifiedScheduleStore } from './unifiedScheduleStore.js';
import { createScheduleStoreForStartup } from './scheduleStartup.js';
import { snapshotSchedule } from './scheduleSnapshot.js';
import {
  inspectScheduleTransition,
  prepareScheduleTransition,
  recoverScheduleTransition,
} from './scheduleTransition.js';

const ID = '01ARZ3NDEKTSV4RRFFQ69G5FAV';
it('GH-208 AC-3 backs up legacy Markdown before migrating and preserves its content', async () => {
  const root = await mkdtemp(join(tmpdir(), 'gh208-root-'));
  const backups = await mkdtemp(join(tmpdir(), 'gh208-backups-'));
  try {
    await mkdir(join(root, 'schedule'));
    const content = serializeEvent({
      id: ID,
      ...validateEventInput({ title: 'local', date: '2026-12-01' }),
    });
    await writeFile(join(root, 'schedule', `${ID}.md`), content);
    const destination = join(backups, 'first');
    expect(await prepareScheduleTransition(root, destination)).toEqual({ count: 1 });
    expect(await readFile(join(destination, `${ID}.md`), 'utf8')).toBe(content);
    expect(await new UnifiedScheduleStore(root).read(ID)).toMatchObject({ title: 'local' });
    expect(await readFile(join(root, 'schedule', `${ID}.md`), 'utf8')).toBe(content);
    await expect(prepareScheduleTransition(root, join(backups, 'again'))).rejects.toThrow();
  } finally {
    await rm(root, { recursive: true, force: true });
    await rm(backups, { recursive: true, force: true });
  }
});

it('GH-208 AC-3 rejects a backup destination inside the workspace before migration', async () => {
  const root = await mkdtemp(join(tmpdir(), 'gh208-root-'));
  try {
    await expect(prepareScheduleTransition(root, join(root, 'backup'))).rejects.toThrow();
    await expect(readFile(join(root, 'schedule', 'state-v2.json'))).rejects.toMatchObject({
      code: 'ENOENT',
    });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it('GH-208 AC-3 leaves malformed legacy data and original writer untouched', async () => {
  const root = await mkdtemp(join(tmpdir(), 'gh208-invalid-'));
  const backups = await mkdtemp(join(tmpdir(), 'gh208-backups-'));
  try {
    await mkdir(join(root, 'schedule'));
    const file = join(root, 'schedule', `${ID}.md`);
    await writeFile(file, 'not a valid event');
    await expect(prepareScheduleTransition(root, join(backups, 'first'))).rejects.toThrow();
    expect(await readFile(file, 'utf8')).toBe('not a valid event');
    await expect(readFile(join(root, 'schedule', 'state-v2.json'))).rejects.toMatchObject({
      code: 'ENOENT',
    });
  } finally {
    await rm(root, { recursive: true, force: true });
    await rm(backups, { recursive: true, force: true });
  }
});

it('GH-208 AC-3 detects a recoverable transition only when state and backup agree', async () => {
  const root = await mkdtemp(join(tmpdir(), 'gh208-recover-'));
  const backups = await mkdtemp(join(tmpdir(), 'gh208-backups-'));
  try {
    await mkdir(join(root, 'schedule'));
    const content = serializeEvent({
      id: ID,
      ...validateEventInput({ title: 'local', date: '2026-12-01' }),
    });
    await writeFile(join(root, 'schedule', `${ID}.md`), content);
    const destination = join(backups, 'first');
    await prepareScheduleTransition(root, destination);
    await rm(join(destination, 'complete.json'));
    expect(await inspectScheduleTransition(root, destination)).toBe('ready-to-finalize');
    const store = new UnifiedScheduleStore(root);
    const otherId = '01ARZ3NDEKTSV4RRFFQ69G5FAW';
    await store.runExclusive(async (tx) => {
      await tx.write({
        id: otherId,
        ...validateEventInput({ title: 'later', date: '2026-12-01' }),
      });
      await tx.remove(otherId);
    });
    await expect(inspectScheduleTransition(root, destination)).rejects.toThrow();
    await writeFile(join(destination, `${ID}.md`), 'altered');
    await expect(inspectScheduleTransition(root, destination)).rejects.toThrow();
  } finally {
    await rm(root, { recursive: true, force: true });
    await rm(backups, { recursive: true, force: true });
  }
});

it('GH-208 AC-3 keeps originals and evidence after interruption at each transition boundary', async () => {
  const fixture = fileURLToPath(new URL('./scheduleTransition.fixture.mjs', import.meta.url));
  for (const step of ['backup-ready', 'state-written']) {
    const root = await mkdtemp(join(tmpdir(), 'gh208-kill-'));
    const backups = await mkdtemp(join(tmpdir(), 'gh208-backups-'));
    try {
      await mkdir(join(root, 'schedule'));
      const content = serializeEvent({
        id: ID,
        ...validateEventInput({ title: 'local', date: '2026-12-01' }),
      });
      await writeFile(join(root, 'schedule', `${ID}.md`), content);
      const destination = join(backups, 'first');
      const child = spawnSync(
        process.execPath,
        ['--import', 'tsx', fixture, root, destination, step],
        { timeout: 15_000 },
      );
      expect(child.signal).toBe('SIGKILL');
      expect(await readFile(join(root, 'schedule', `${ID}.md`), 'utf8')).toBe(content);
      expect(await readFile(join(destination, `${ID}.md`), 'utf8')).toBe(content);
      if (step === 'state-written') {
        expect(await inspectScheduleTransition(root, destination)).toBe('ready-to-finalize');
        await recoverScheduleTransition(root, destination);
        expect(await inspectScheduleTransition(root, destination)).toBe('complete');
        await expect(readFile(join(root, '.workbench.lock'))).rejects.toMatchObject({
          code: 'ENOENT',
        });
      } else {
        await expect(readFile(join(root, 'schedule', 'state-v2.json'))).rejects.toMatchObject({
          code: 'ENOENT',
        });
        expect(await inspectScheduleTransition(root, destination)).toBe('ready-to-migrate');
        await recoverScheduleTransition(root, destination);
        expect(await inspectScheduleTransition(root, destination)).toBe('complete');
      }
    } finally {
      await rm(root, { recursive: true, force: true });
      await rm(backups, { recursive: true, force: true });
    }
  }
}, 40_000);

it('GH-208 AC-3 never removes a lock held by a live process', async () => {
  const root = await mkdtemp(join(tmpdir(), 'gh208-live-'));
  const backups = await mkdtemp(join(tmpdir(), 'gh208-backups-'));
  try {
    const lock = join(root, '.workbench.lock');
    await writeFile(lock, `${process.pid}\n`, { mode: 0o600 });
    await expect(recoverScheduleTransition(root, join(backups, 'unused'))).rejects.toThrow();
    expect(await readFile(lock, 'utf8')).toBe(`${process.pid}\n`);
  } finally {
    await rm(root, { recursive: true, force: true });
    await rm(backups, { recursive: true, force: true });
  }
});

it('GH-208 AC-3 resumes an incomplete transition when no workspace lock remains', async () => {
  const root = await mkdtemp(join(tmpdir(), 'gh208-unlocked-'));
  const backups = await mkdtemp(join(tmpdir(), 'gh208-backups-'));
  try {
    await mkdir(join(root, 'schedule'));
    const content = serializeEvent({
      id: ID,
      ...validateEventInput({ title: 'local', date: '2026-12-01' }),
    });
    await writeFile(join(root, 'schedule', `${ID}.md`), content);
    const backup = join(backups, 'first');
    await prepareScheduleTransition(root, backup);
    await rm(join(backup, 'complete.json'));
    await recoverScheduleTransition(root, backup);
    await recoverScheduleTransition(root, backup);
    expect(await inspectScheduleTransition(root, backup)).toBe('complete');
  } finally {
    await rm(root, { recursive: true, force: true });
    await rm(backups, { recursive: true, force: true });
  }
});

it('GH-208 AC-3 refuses a copied backup at another location', async () => {
  const root = await mkdtemp(join(tmpdir(), 'gh208-bound-'));
  const backups = await mkdtemp(join(tmpdir(), 'gh208-backups-'));
  try {
    await mkdir(join(root, 'schedule'));
    const content = serializeEvent({
      id: ID,
      ...validateEventInput({ title: 'local', date: '2026-12-01' }),
    });
    await writeFile(join(root, 'schedule', `${ID}.md`), content);
    const backup = join(backups, 'first');
    await prepareScheduleTransition(root, backup);
    const copied = join(root, 'backup-copy');
    await cp(backup, copied, { recursive: true });
    await expect(inspectScheduleTransition(root, copied)).rejects.toThrow();
  } finally {
    await rm(root, { recursive: true, force: true });
    await rm(backups, { recursive: true, force: true });
  }
});

it('GH-208 AC-3 holds the unified-store lock throughout the backup and migration', async () => {
  const root = await mkdtemp(join(tmpdir(), 'gh208-lock-'));
  const backups = await mkdtemp(join(tmpdir(), 'gh208-backups-'));
  try {
    const fixture = fileURLToPath(new URL('./scheduleTransitionLock.fixture.mjs', import.meta.url));
    await prepareScheduleTransition(root, join(backups, 'first'), {
      onStep: (step) => {
        if (step !== 'backup-ready') return;
        const child = spawnSync(process.execPath, ['--import', 'tsx', fixture, root], {
          timeout: 10_000,
        });
        expect(child.status).toBe(0);
      },
    });
  } finally {
    await rm(root, { recursive: true, force: true });
    await rm(backups, { recursive: true, force: true });
  }
}, 20_000);

it('GH-208 AC-3 keeps its lock until an unawaited migration settles', async () => {
  const root = await mkdtemp(join(tmpdir(), 'gh208-guard-'));
  try {
    const store = new UnifiedScheduleStore(root);
    let settled = false;
    let operation: Promise<number> | undefined;
    await store.withMigrationLock(async (migrate) => {
      operation = migrate().then((count) => {
        settled = true;
        return count;
      });
    });
    expect(settled).toBe(true);
    expect(await operation).toBe(0);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it('GH-208 AC-3 refuses server startup during interrupted migration until offline recovery finalizes', async () => {
  const root = await mkdtemp(join(tmpdir(), 'gh208-interrupted-'));
  const backups = await mkdtemp(join(tmpdir(), 'gh208-backups-'));
  const backup = join(backups, 'first');
  try {
    await mkdir(join(root, 'schedule'));
    await expect(
      prepareScheduleTransition(root, backup, {
        onStep: (step) => {
          if (step === 'state-written') throw new Error('stop');
        },
      }),
    ).rejects.toThrow();
    await expect(createScheduleStoreForStartup(root, false)).rejects.toThrow();
    await expect(createScheduleStoreForStartup(root, true)).rejects.toThrow();
    await recoverScheduleTransition(root, backup);
    await expect(createScheduleStoreForStartup(root, true)).rejects.toThrow();
    await snapshotSchedule(root, join(backups, 'baseline.json'));
    expect(await createScheduleStoreForStartup(root, true)).toBeInstanceOf(UnifiedScheduleStore);
  } finally {
    await rm(root, { recursive: true, force: true });
    await rm(backups, { recursive: true, force: true });
  }
});

it('GH-208 AC-3 never falls back to old Markdown when migrated state is lost', async () => {
  const root = await mkdtemp(join(tmpdir(), 'gh208-lost-state-'));
  const backups = await mkdtemp(join(tmpdir(), 'gh208-backups-'));
  try {
    await mkdir(join(root, 'schedule'));
    await prepareScheduleTransition(root, join(backups, 'first'));
    await rm(join(root, 'schedule', 'state-v2.json'));
    await expect(createScheduleStoreForStartup(root, false)).rejects.toThrow();
    await expect(createScheduleStoreForStartup(root, true)).rejects.toThrow();
  } finally {
    await rm(root, { recursive: true, force: true });
    await rm(backups, { recursive: true, force: true });
  }
});
it('GH-208 AC-3 rejects a symlink before creating backup or migration marker', async () => {
  const root = await mkdtemp(join(tmpdir(), 'gh208-link-'));
  const backups = await mkdtemp(join(tmpdir(), 'gh208-backups-'));
  const backup = join(backups, 'first');
  try {
    await mkdir(join(root, 'schedule'));
    const content = serializeEvent({
      id: ID,
      ...validateEventInput({ title: 'local', date: '2026-12-01' }),
    });
    await writeFile(join(root, 'target.md'), content);
    await symlink(join(root, 'target.md'), join(root, 'schedule', `${ID}.md`));
    await expect(prepareScheduleTransition(root, backup)).rejects.toThrow();
    await expect(
      readFile(join(root, '.workbench', 'schedule-transition.json')),
    ).rejects.toMatchObject({ code: 'ENOENT' });
    await expect(readFile(join(backup, 'manifest.json'))).rejects.toMatchObject({ code: 'ENOENT' });
  } finally {
    await rm(root, { recursive: true, force: true });
    await rm(backups, { recursive: true, force: true });
  }
});

it('GH-208 AC-3 rejects identically corrupted transition completion markers', async () => {
  const root = await mkdtemp(join(tmpdir(), 'gh208-marker-root-'));
  const backups = await mkdtemp(join(tmpdir(), 'gh208-marker-backup-'));
  try {
    await mkdir(join(root, 'schedule'));
    await prepareScheduleTransition(root, join(backups, 'first'));
    await writeFile(join(root, '.workbench', 'schedule-transition.json'), '{}');
    await writeFile(join(root, '.workbench', 'schedule-transition-ready.json'), '{}');
    await expect(createScheduleStoreForStartup(root, true)).rejects.toThrow();
  } finally {
    await rm(root, { recursive: true, force: true });
    await rm(backups, { recursive: true, force: true });
  }
});
it('GH-208 AC-3 recovers the initial Markdown backup only before the first durable snapshot', async () => {
  const root = await mkdtemp(join(tmpdir(), 'gh208-first-backup-'));
  const backups = await mkdtemp(join(tmpdir(), 'gh208-first-private-'));
  try {
    await mkdir(join(root, 'schedule'));
    const backup = join(backups, 'original');
    await prepareScheduleTransition(root, backup);
    await expect(createScheduleStoreForStartup(root, false)).rejects.toThrow();
    await rm(join(root, 'schedule', 'state-v2.json'));
    await recoverScheduleTransition(root, backup);
    await snapshotSchedule(root, join(backups, 'baseline.json'));
    expect(await createScheduleStoreForStartup(root, false)).toBeInstanceOf(UnifiedScheduleStore);
    await rm(join(root, 'schedule', 'state-v2.json'));
    await expect(recoverScheduleTransition(root, backup)).rejects.toThrow();
  } finally {
    await rm(root, { recursive: true, force: true });
    await rm(backups, { recursive: true, force: true });
  }
});
