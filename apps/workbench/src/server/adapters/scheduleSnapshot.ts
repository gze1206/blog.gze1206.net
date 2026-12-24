import { assertProtectedBackupAncestors } from './protectedBackupPath.js';
import { constants } from 'node:fs';
import { createHash } from 'node:crypto';
import { lstat, open, readFile, readdir, realpath, unlink } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { acquireWorkspaceLock } from './journalStore.js';
import { resolveWorkspacePath } from './paths.js';
import { atomicWriteFile, createDirectoryDurably } from './atomicWrite.js';
import { UnifiedScheduleStore } from './unifiedScheduleStore.js';

export function assertSnapshotSize(size: number): void {
  if (!Number.isSafeInteger(size) || size < 0 || size > 50_000_000)
    throw new Error('schedule snapshot rejected');
}

async function checkedPaths(root: string, snapshot: string) {
  if (
    !isAbsolute(root) ||
    !isAbsolute(snapshot) ||
    resolve(snapshot) !== snapshot ||
    typeof process.getuid !== 'function'
  )
    throw new Error('schedule snapshot rejected');
  const workspace = await realpath(root);
  const parent = await realpath(dirname(snapshot));
  await assertProtectedBackupAncestors(parent);
  const info = await lstat(parent);
  if (
    !info.isDirectory() ||
    info.isSymbolicLink() ||
    info.uid !== process.getuid() ||
    (info.mode & 0o077) !== 0
  )
    throw new Error('schedule snapshot rejected');
  const file = join(parent, basename(snapshot));
  const rel = relative(workspace, file);
  if (rel === '' || (!rel.startsWith(`..${sep}`) && rel !== '..' && !isAbsolute(rel)))
    throw new Error('schedule snapshot rejected');
  return { workspace, parent, file };
}

/** Caller must stop every schedule writer and prevent restart for the operation. */
export async function snapshotSchedule(root: string, snapshot: string): Promise<void> {
  const { workspace, parent, file } = await checkedPaths(root, snapshot);
  const lockPath = await resolveWorkspacePath(workspace, '.workbench.lock');
  const lock = await acquireWorkspaceLock(lockPath);
  try {
    const bytes = await new UnifiedScheduleStore(workspace).exportBackup();
    const marker = await readFile(
      await resolveWorkspacePath(workspace, '.workbench/schedule-transition.json'),
      'utf8',
    );
    const ready = await readFile(
      await resolveWorkspacePath(workspace, '.workbench/schedule-transition-ready.json'),
      'utf8',
    );
    if (marker !== ready) throw new Error('schedule snapshot rejected');
    const binding = createHash('sha256')
      .update(JSON.stringify([workspace, marker]))
      .digest('hex');
    const data = Buffer.from(bytes).toString('base64');
    const checksum = createHash('sha256').update(bytes).digest('hex');
    const envelope = JSON.stringify({ format: 1, workspace, marker, binding, checksum, data });
    assertSnapshotSize(Buffer.byteLength(envelope));
    const output = await open(
      file,
      constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY | constants.O_NOFOLLOW,
      0o600,
    );
    try {
      await output.writeFile(envelope);
      await output.sync();
    } finally {
      await output.close();
    }
    const directory = await open(parent, constants.O_RDONLY);
    try {
      await directory.sync();
    } finally {
      await directory.close();
    }
    await atomicWriteFile(
      await resolveWorkspacePath(workspace, '.workbench/schedule-baseline.json'),
      JSON.stringify({
        format: 1,
        binding: createHash('sha256').update(marker).digest('hex'),
        checksum,
      }),
    );
  } finally {
    await lock.close().catch(() => undefined);
    await unlink(lockPath).catch(() => undefined);
  }
}

/** Never overwrite state; reconciliation with Google is an operator step before re-enabling sync. */
export async function restoreSchedule(root: string, snapshot: string): Promise<void> {
  const { workspace, file } = await checkedPaths(root, snapshot);
  const input = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  let bytes: Uint8Array;
  try {
    const info = await input.stat();
    if (
      !info.isFile() ||
      info.nlink !== 1 ||
      info.uid !== process.getuid?.() ||
      (info.mode & 0o077) !== 0
    )
      throw new Error('schedule snapshot rejected');
    assertSnapshotSize(info.size);
    bytes = await input.readFile();
    assertSnapshotSize(bytes.byteLength);
  } finally {
    await input.close();
  }
  const marker = await resolveWorkspacePath(workspace, '.workbench/schedule-transition.json');
  const ready = await resolveWorkspacePath(workspace, '.workbench/schedule-transition-ready.json');
  const markerText = await readFile(marker, 'utf8');
  if (markerText !== (await readFile(ready, 'utf8'))) throw new Error('schedule snapshot rejected');
  const value: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('schedule snapshot rejected');
  const envelope = value as Record<string, unknown>;
  const binding = createHash('sha256')
    .update(JSON.stringify([workspace, markerText]))
    .digest('hex');
  if (
    Object.keys(envelope).sort().join(',') !== 'binding,checksum,data,format,marker,workspace' ||
    envelope.workspace !== workspace ||
    envelope.marker !== markerText ||
    envelope.format !== 1 ||
    envelope.binding !== binding ||
    typeof envelope.data !== 'string' ||
    typeof envelope.checksum !== 'string' ||
    !/^[A-Za-z0-9+/]*={0,2}$/u.test(envelope.data)
  )
    throw new Error('schedule snapshot rejected');
  const decoded = Buffer.from(envelope.data, 'base64');
  if (
    decoded.toString('base64') !== envelope.data ||
    createHash('sha256').update(decoded).digest('hex') !== envelope.checksum
  )
    throw new Error('schedule snapshot rejected');
  bytes = decoded;
  const lockPath = await resolveWorkspacePath(workspace, '.workbench.lock');
  const lock = await acquireWorkspaceLock(lockPath);
  try {
    const state = await resolveWorkspacePath(workspace, 'schedule/state-v2.json');
    try {
      await lstat(state);
      throw new Error('schedule state already exists');
    } catch (error) {
      if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) throw error;
    }
    await atomicWriteFile(
      await resolveWorkspacePath(workspace, '.workbench/schedule-restored.json'),
      JSON.stringify({ format: 1, reconciliationRequired: true }),
    );
    await new UnifiedScheduleStore(workspace).restoreBackup(bytes);
  } finally {
    await lock.close().catch(() => undefined);
    await unlink(lockPath).catch(() => undefined);
  }
}

/** Restore a snapshot into a deliberately empty new workspace; synchronization stays disabled. */
export async function restoreScheduleNew(root: string, snapshot: string): Promise<void> {
  const { workspace, file } = await checkedPaths(root, snapshot);
  const input = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  let raw: Uint8Array;
  try {
    const info = await input.stat();
    if (
      !info.isFile() ||
      info.nlink !== 1 ||
      info.uid !== process.getuid?.() ||
      (info.mode & 0o077) !== 0
    )
      throw new Error('schedule snapshot rejected');
    assertSnapshotSize(info.size);
    raw = await input.readFile();
    assertSnapshotSize(raw.byteLength);
  } finally {
    await input.close();
  }
  const value: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(raw));
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('schedule snapshot rejected');
  const envelope = value as Record<string, unknown>;
  if (
    Object.keys(envelope).sort().join(',') !== 'binding,checksum,data,format,marker,workspace' ||
    envelope.format !== 1 ||
    typeof envelope.workspace !== 'string' ||
    !isAbsolute(envelope.workspace) ||
    typeof envelope.marker !== 'string' ||
    typeof envelope.data !== 'string' ||
    typeof envelope.checksum !== 'string' ||
    !/^[A-Za-z0-9+/]*={0,2}$/u.test(envelope.data)
  )
    throw new Error('schedule snapshot rejected');
  const binding = createHash('sha256')
    .update(JSON.stringify([envelope.workspace, envelope.marker]))
    .digest('hex');
  const marker: unknown = JSON.parse(envelope.marker);
  if (
    envelope.binding !== binding ||
    !marker ||
    typeof marker !== 'object' ||
    Array.isArray(marker) ||
    Object.keys(marker).sort().join(',') !== 'binding,format' ||
    !('format' in marker) ||
    marker.format !== 1 ||
    !('binding' in marker) ||
    typeof marker.binding !== 'string' ||
    !/^[a-f0-9]{64}$/u.test(marker.binding)
  )
    throw new Error('schedule snapshot rejected');
  const bytes = Buffer.from(envelope.data, 'base64');
  if (
    bytes.toString('base64') !== envelope.data ||
    createHash('sha256').update(bytes).digest('hex') !== envelope.checksum
  )
    throw new Error('schedule snapshot rejected');
  const lockPath = await resolveWorkspacePath(workspace, '.workbench.lock');
  const lock = await acquireWorkspaceLock(lockPath);
  try {
    if ((await readdir(workspace)).some((name) => name !== '.workbench.lock'))
      throw new Error('restore destination must be empty');
    await createDirectoryDurably(await resolveWorkspacePath(workspace, '.workbench'));
    await atomicWriteFile(
      await resolveWorkspacePath(workspace, '.workbench/schedule-restored.json'),
      JSON.stringify({ format: 1, reconciliationRequired: true }),
    );
    await atomicWriteFile(
      await resolveWorkspacePath(workspace, '.workbench/schedule-transition.json'),
      envelope.marker,
    );
    await new UnifiedScheduleStore(workspace).restoreBackup(bytes);
    await atomicWriteFile(
      await resolveWorkspacePath(workspace, '.workbench/schedule-baseline.json'),
      JSON.stringify({
        format: 1,
        binding: createHash('sha256').update(envelope.marker).digest('hex'),
        checksum: envelope.checksum,
      }),
    );
    await atomicWriteFile(
      await resolveWorkspacePath(workspace, '.workbench/schedule-transition-ready.json'),
      envelope.marker,
    );
  } finally {
    await lock.close().catch(() => undefined);
    await unlink(lockPath).catch(() => undefined);
  }
}
