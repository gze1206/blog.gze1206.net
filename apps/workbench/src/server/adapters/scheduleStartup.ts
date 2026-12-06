import { lstat, readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { resolveWorkspacePath } from './paths.js';
import { ServerScheduleStore, type ScheduleStore } from './scheduleStore.js';
import { UnifiedScheduleStore } from './unifiedScheduleStore.js';

/** Existing unified data stays authoritative even when Google synchronization is disabled. */
export async function createScheduleStoreForStartup(
  root: string,
  enabled: boolean,
): Promise<ScheduleStore> {
  if (enabled) {
    const restored = await resolveWorkspacePath(root, '.workbench/schedule-restored.json');
    try {
      await lstat(restored);
      throw new Error('schedule reconciliation required');
    } catch (error) {
      if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) throw error;
    }
  }
  const marker = await resolveWorkspacePath(root, '.workbench/schedule-transition.json');
  let migrated = false;
  try {
    const markerInfo = await lstat(marker);
    migrated = true;
    if (
      !markerInfo.isFile() ||
      markerInfo.isSymbolicLink() ||
      markerInfo.size > 1024 ||
      markerInfo.uid !== process.getuid?.() ||
      (markerInfo.mode & 0o077) !== 0
    )
      throw new Error('invalid schedule transition');
    const ready = await resolveWorkspacePath(root, '.workbench/schedule-transition-ready.json');
    const readyInfo = await lstat(ready);
    if (
      !readyInfo.isFile() ||
      readyInfo.isSymbolicLink() ||
      readyInfo.size > 1024 ||
      readyInfo.uid !== process.getuid?.() ||
      (readyInfo.mode & 0o077) !== 0 ||
      (await readFile(marker, 'utf8')) !== (await readFile(ready, 'utf8'))
    )
      throw new Error('schedule transition incomplete');
    const value: unknown = JSON.parse(await readFile(marker, 'utf8'));
    if (
      !value ||
      typeof value !== 'object' ||
      Array.isArray(value) ||
      Object.keys(value).sort().join(',') !== 'binding,format' ||
      !('format' in value) ||
      value.format !== 1 ||
      !('binding' in value) ||
      typeof value.binding !== 'string' ||
      !/^[a-f0-9]{64}$/u.test(value.binding)
    )
      throw new Error('invalid schedule transition');
    const baselinePath = await resolveWorkspacePath(root, '.workbench/schedule-baseline.json');
    const baselineInfo = await lstat(baselinePath);
    if (
      !baselineInfo.isFile() ||
      baselineInfo.isSymbolicLink() ||
      baselineInfo.uid !== process.getuid?.() ||
      (baselineInfo.mode & 0o077) !== 0 ||
      baselineInfo.size > 1024
    )
      throw new Error('schedule baseline rejected');
    const baseline: unknown = JSON.parse(await readFile(baselinePath, 'utf8'));
    const markerText = await readFile(marker, 'utf8');
    const binding = createHash('sha256').update(markerText).digest('hex');
    if (
      !baseline ||
      typeof baseline !== 'object' ||
      Array.isArray(baseline) ||
      Object.keys(baseline).sort().join(',') !== 'binding,checksum,format' ||
      !('format' in baseline) ||
      baseline.format !== 1 ||
      !('binding' in baseline) ||
      baseline.binding !== binding ||
      !('checksum' in baseline) ||
      typeof baseline.checksum !== 'string' ||
      !/^[a-f0-9]{64}$/u.test(baseline.checksum)
    )
      throw new Error('schedule baseline rejected');
  } catch (error) {
    if (!(
      error instanceof Error &&
      'code' in error &&
      error.code === 'ENOENT' &&
      'path' in error &&
      error.path === marker
    ))
      throw error;
  }
  const state = await resolveWorkspacePath(root, 'schedule/state-v2.json');
  try {
    const info = await lstat(state);
    if (!info.isFile() || info.isSymbolicLink()) throw new Error('invalid schedule state');
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) throw error;
    if (enabled || migrated) throw new Error('schedule migration required', { cause: error });
    return new ServerScheduleStore(root);
  }
  if (enabled && !migrated) throw new Error('verified schedule transition required');
  const store = new UnifiedScheduleStore(root, undefined, false, true);
  await store.list();
  return store;
}
