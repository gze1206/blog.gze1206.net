import { assertProtectedBackupAncestors } from './protectedBackupPath.js';
import { constants } from 'node:fs';
import { acquireCalendarSyncLock, resolveScheduleLockPath } from './calendarSyncLock.js';
import { createHash } from 'node:crypto';
import { lstat, mkdir, open, readFile, readdir, realpath, unlink } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { assertScheduleId, parseEvent } from '../../core/schedule/event.js';
import { atomicWriteFile, createDirectoryDurably } from './atomicWrite.js';
import { acquireWorkspaceLock } from './journalStore.js';
import { resolveWorkspacePath } from './paths.js';
import { UnifiedScheduleStore } from './unifiedScheduleStore.js';

/** Caller must stop old and external writers before invoking this offline transition. */
export async function prepareScheduleTransition(
  root: string,
  backup: string,
  options: { onStep?: (step: 'backup-ready' | 'state-written') => void } = {},
): Promise<{ count: number }> {
  if (
    !isAbsolute(root) ||
    !isAbsolute(backup) ||
    resolve(backup) !== backup ||
    typeof process.getuid !== 'function'
  )
    throw new Error('schedule transition rejected');
  const workspace = await realpath(root);
  const parent = await realpath(dirname(backup));
  await assertProtectedBackupAncestors(parent);
  const parentStat = await lstat(parent);
  if (
    !parentStat.isDirectory() ||
    parentStat.uid !== process.getuid() ||
    (parentStat.mode & 0o077) !== 0
  )
    throw new Error('schedule transition rejected');
  const destination = join(parent, basename(backup));
  const relation = relative(workspace, destination);
  if (
    relation === '' ||
    (!relation.startsWith(`..${sep}`) && relation !== '..' && !isAbsolute(relation))
  )
    throw new Error('schedule transition rejected');
  const lockPath = await resolveWorkspacePath(workspace, '.workbench.lock');
  const lock = await acquireWorkspaceLock(lockPath);
  try {
    const store = new UnifiedScheduleStore(workspace);
    return await store.withMigrationLock(async (migrate) => {
      const state = await resolveWorkspacePath(workspace, 'schedule/state-v2.json');
      try {
        await lstat(state);
        throw new Error('schedule transition already started');
      } catch (error) {
        if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) throw error;
      }
      const schedule = await resolveWorkspacePath(workspace, 'schedule');
      let names: string[];
      try {
        names = (await readdir(schedule)).filter((name) => name.endsWith('.md')).sort();
      } catch (error) {
        if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) throw error;
        names = [];
      }
      const snapshot: Record<string, string> = {};
      for (const name of names) {
        const id = name.slice(0, -3);
        assertScheduleId(id);
        const original = await lstat(join(schedule, name));
        if (!original.isFile() || original.isSymbolicLink())
          throw new Error('legacy schedule rejected');
        const path = await resolveWorkspacePath(workspace, `schedule/${name}`);
        if (!(await lstat(path)).isFile()) throw new Error('legacy schedule rejected');
        const content = new TextDecoder('utf-8', { fatal: true }).decode(await readFile(path));
        parseEvent(id, content);
        snapshot[id] = content;
      }
      await mkdir(destination, { mode: 0o700 });
      const parentHandle = await open(parent, 'r');
      try {
        await parentHandle.sync();
      } finally {
        await parentHandle.close();
      }
      const manifest: Record<string, string> = {};
      for (const [id, content] of Object.entries(snapshot)) {
        const target = join(destination, `${id}.md`);
        await atomicWriteFile(target, content);
        if ((await readFile(target, 'utf8')) !== content) throw new Error('schedule backup failed');
        manifest[id] = createHash('sha256').update(content).digest('hex');
      }
      const manifestText = JSON.stringify({ format: 1, files: manifest });
      await atomicWriteFile(join(destination, 'manifest.json'), manifestText);
      const markerDir = await resolveWorkspacePath(workspace, '.workbench');
      await createDirectoryDurably(markerDir);
      const markerPath = await resolveWorkspacePath(
        workspace,
        '.workbench/schedule-transition.json',
      );
      try {
        await lstat(markerPath);
        throw new Error('schedule transition already started');
      } catch (error) {
        if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) throw error;
      }
      const binding = createHash('sha256')
        .update(JSON.stringify([workspace, destination, manifestText]))
        .digest('hex');
      await atomicWriteFile(markerPath, JSON.stringify({ format: 1, binding }));
      options.onStep?.('backup-ready');
      await migrate();
      options.onStep?.('state-written');
      const migrated = await store.exportMarkdown();
      if (JSON.stringify(migrated) !== JSON.stringify(snapshot))
        throw new Error('schedule transition uncertain');
      await atomicWriteFile(
        join(destination, 'complete.json'),
        JSON.stringify({ format: 1, count: names.length }),
      );
      await atomicWriteFile(
        await resolveWorkspacePath(workspace, '.workbench/schedule-transition-ready.json'),
        JSON.stringify({ format: 1, binding }),
      );
      return { count: names.length };
    });
  } finally {
    await lock.close().catch(() => undefined);
    await unlink(lockPath).catch(() => undefined);
  }
}

/** Inspect only after all schedule writers have been stopped and prevented from restarting. */
export async function inspectScheduleTransition(
  root: string,
  backup: string,
): Promise<'ready-to-migrate' | 'ready-to-finalize' | 'complete'> {
  if (
    !isAbsolute(root) ||
    !isAbsolute(backup) ||
    resolve(backup) !== backup ||
    typeof process.getuid !== 'function'
  )
    throw new Error('schedule recovery rejected');
  const directory = await lstat(backup);
  if (
    !directory.isDirectory() ||
    directory.isSymbolicLink() ||
    directory.uid !== process.getuid() ||
    (directory.mode & 0o077) !== 0
  )
    throw new Error('schedule recovery rejected');
  const manifestFile = join(backup, 'manifest.json');
  const manifestStat = await lstat(manifestFile);
  if (!manifestStat.isFile() || manifestStat.isSymbolicLink() || manifestStat.size > 1_048_576)
    throw new Error('schedule recovery rejected');
  const workspace = await realpath(root);
  const destination = await realpath(backup);
  const relation = relative(workspace, destination);
  if (
    relation === '' ||
    (!relation.startsWith(`..${sep}`) && relation !== '..' && !isAbsolute(relation))
  )
    throw new Error('schedule recovery rejected');
  const manifestText = await readFile(manifestFile, 'utf8');
  const markerPath = await resolveWorkspacePath(workspace, '.workbench/schedule-transition.json');
  const markerStat = await lstat(markerPath);
  if (
    !markerStat.isFile() ||
    markerStat.isSymbolicLink() ||
    markerStat.uid !== process.getuid() ||
    (markerStat.mode & 0o077) !== 0 ||
    markerStat.size > 1024
  )
    throw new Error('schedule recovery rejected');
  const binding = createHash('sha256')
    .update(JSON.stringify([workspace, destination, manifestText]))
    .digest('hex');
  const marker: unknown = JSON.parse(await readFile(markerPath, 'utf8'));
  if (
    !marker ||
    typeof marker !== 'object' ||
    Array.isArray(marker) ||
    !('format' in marker) ||
    marker.format !== 1 ||
    !('binding' in marker) ||
    marker.binding !== binding ||
    Object.keys(marker).sort().join(',') !== 'binding,format'
  )
    throw new Error('schedule recovery rejected');
  const value: unknown = JSON.parse(manifestText);
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('schedule recovery rejected');
  const manifest = value as Record<string, unknown>;
  if (
    manifest.format !== 1 ||
    !manifest.files ||
    typeof manifest.files !== 'object' ||
    Array.isArray(manifest.files) ||
    Object.keys(manifest).sort().join(',') !== 'files,format'
  )
    throw new Error('schedule recovery rejected');
  const files = manifest.files as Record<string, unknown>;
  const snapshot: Record<string, string> = {};
  for (const [id, hash] of Object.entries(files).sort(([a], [b]) => a.localeCompare(b))) {
    assertScheduleId(id);
    if (typeof hash !== 'string' || !/^[0-9a-f]{64}$/u.test(hash))
      throw new Error('schedule recovery rejected');
    const filename = join(backup, `${id}.md`);
    const stat = await lstat(filename);
    if (
      !stat.isFile() ||
      stat.isSymbolicLink() ||
      stat.uid !== process.getuid() ||
      (stat.mode & 0o077) !== 0
    )
      throw new Error('schedule recovery rejected');
    const content = new TextDecoder('utf-8', { fatal: true }).decode(await readFile(filename));
    parseEvent(id, content);
    if (createHash('sha256').update(content).digest('hex') !== hash)
      throw new Error('schedule recovery rejected');
    snapshot[id] = content;
  }
  const statePath = await resolveWorkspacePath(root, 'schedule/state-v2.json');
  let stateStat;
  try {
    stateStat = await lstat(statePath);
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) throw error;
    try {
      await lstat(await resolveWorkspacePath(workspace, '.workbench/schedule-baseline.json'));
      throw new Error('schedule recovery rejected', { cause: error });
    } catch (completeError) {
      if (!(
        completeError instanceof Error &&
        'code' in completeError &&
        completeError.code === 'ENOENT'
      ))
        throw completeError;
    }
    const schedule = await resolveWorkspacePath(workspace, 'schedule');
    const names = (await readdir(schedule)).filter((name) => name.endsWith('.md')).sort();
    if (
      names.join(',') !==
      Object.keys(snapshot)
        .sort()
        .map((id) => `${id}.md`)
        .join(',')
    )
      throw new Error('schedule recovery rejected', { cause: error });
    for (const id of Object.keys(snapshot)) {
      const filename = await resolveWorkspacePath(workspace, `schedule/${id}.md`);
      const stat = await lstat(filename);
      if (
        !stat.isFile() ||
        stat.isSymbolicLink() ||
        (await readFile(filename, 'utf8')) !== snapshot[id]
      )
        throw new Error('schedule recovery rejected', { cause: error });
    }
    return 'ready-to-migrate';
  }
  if (!stateStat.isFile() || stateStat.isSymbolicLink())
    throw new Error('schedule recovery rejected');
  const raw = await readFile(statePath);
  const state: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(raw));
  if (!state || typeof state !== 'object' || Array.isArray(state))
    throw new Error('schedule recovery rejected');
  const record = state as Record<string, unknown>;
  if (
    record.format !== 2 ||
    record.generation !== 0 ||
    Object.keys(record).sort().join(',') !== 'entries,format,generation' ||
    !record.entries ||
    typeof record.entries !== 'object' ||
    Array.isArray(record.entries)
  )
    throw new Error('schedule recovery rejected');
  const entries = record.entries as Record<string, unknown>;
  if (Object.keys(snapshot).sort().join(',') !== Object.keys(entries).sort().join(','))
    throw new Error('schedule recovery rejected');
  for (const [id, source] of Object.entries(snapshot)) {
    const expected = { source, revision: 0, pending: null, deleted: false, sync: null };
    if (JSON.stringify(entries[id]) !== JSON.stringify(expected))
      throw new Error('schedule recovery rejected');
  }
  try {
    const complete = JSON.parse(await readFile(join(backup, 'complete.json'), 'utf8')) as unknown;
    if (
      !complete ||
      typeof complete !== 'object' ||
      !('format' in complete) ||
      complete.format !== 1 ||
      !('count' in complete) ||
      complete.count !== Object.keys(files).length
    )
      throw new Error('schedule recovery rejected');
    return 'complete';
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT')
      return 'ready-to-finalize';
    throw error;
  }
}

/** Offline recovery requires all writers stopped in this process's PID namespace. */
export async function recoverScheduleTransition(root: string, backup: string): Promise<void> {
  if (!isAbsolute(root) || typeof process.getuid !== 'function')
    throw new Error('schedule recovery rejected');
  const workspace = await realpath(root);
  const scheduleLock = await resolveScheduleLockPath(workspace);
  const lockPath = await resolveWorkspacePath(workspace, '.workbench.lock');
  const initialRelease = acquireCalendarSyncLock(scheduleLock);
  try {
    const stale = await open(
      lockPath,
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
    ).catch((error: unknown) => {
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return undefined;
      throw error;
    });
    if (stale) {
      try {
        const stat = await stale.stat();
        if (
          !stat.isFile() ||
          stat.uid !== process.getuid() ||
          (stat.mode & 0o077) !== 0 ||
          stat.size > 32
        )
          throw new Error('schedule recovery rejected');
        const text = await stale.readFile('utf8');
        if (!/^[1-9][0-9]{0,9}\n$/u.test(text)) throw new Error('schedule recovery rejected');
        const pid = Number(text.trim());
        if (!Number.isSafeInteger(pid) || pid > 2_147_483_647)
          throw new Error('schedule recovery rejected');
        try {
          process.kill(pid, 0);
          throw new Error('schedule recovery rejected');
        } catch (error) {
          if (!(error instanceof Error && 'code' in error && error.code === 'ESRCH')) throw error;
        }
        const current = await lstat(lockPath);
        if (!current.isFile() || current.ino !== stat.ino || current.dev !== stat.dev)
          throw new Error('schedule recovery rejected');
        await unlink(lockPath);
      } finally {
        await stale.close();
      }
    }
  } finally {
    initialRelease();
  }
  const lock = await acquireWorkspaceLock(lockPath);
  try {
    const store = new UnifiedScheduleStore(workspace);
    await store.withMigrationLock(async (migrate) => {
      let state = await inspectScheduleTransition(workspace, backup);
      if (state === 'ready-to-migrate') {
        await migrate();
        state = await inspectScheduleTransition(workspace, backup);
      }
      if (state !== 'complete' && state !== 'ready-to-finalize')
        throw new Error('schedule recovery rejected');
      const manifest: unknown = JSON.parse(await readFile(join(backup, 'manifest.json'), 'utf8'));
      if (
        !manifest ||
        typeof manifest !== 'object' ||
        !('files' in manifest) ||
        !manifest.files ||
        typeof manifest.files !== 'object' ||
        Array.isArray(manifest.files)
      )
        throw new Error('schedule recovery rejected');
      if (state !== 'complete')
        await atomicWriteFile(
          join(backup, 'complete.json'),
          JSON.stringify({ format: 1, count: Object.keys(manifest.files).length }),
        );
      const markerPath = await resolveWorkspacePath(
        workspace,
        '.workbench/schedule-transition.json',
      );
      await atomicWriteFile(
        await resolveWorkspacePath(workspace, '.workbench/schedule-transition-ready.json'),
        await readFile(markerPath, 'utf8'),
      );
    });
  } finally {
    await lock.close().catch(() => undefined);
    await unlink(lockPath).catch(() => undefined);
  }
}
