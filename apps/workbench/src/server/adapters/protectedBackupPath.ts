import { lstat } from 'node:fs/promises';
import { isAbsolute, join, parse, sep } from 'node:path';

/** Canonical parent and its ancestors must not be replaceable by untrusted users. */
export async function assertProtectedBackupAncestors(parent: string): Promise<void> {
  if (!isAbsolute(parent) || typeof process.getuid !== 'function')
    throw new Error('backup path rejected');
  const uid = process.getuid();
  const root = parse(parent).root;
  let current = root;
  for (const part of parent.slice(root.length).split(sep).filter(Boolean)) {
    current = join(current, part);
    const stat = await lstat(current);
    if (!stat.isDirectory() || stat.isSymbolicLink() || (stat.uid !== 0 && stat.uid !== uid))
      throw new Error('backup path rejected');
    if ((stat.mode & 0o022) !== 0 && !(stat.uid === 0 && (stat.mode & 0o1000) !== 0))
      throw new Error('backup path rejected');
  }
}
