import { constants } from 'node:fs';
import { lstat, open, realpath } from 'node:fs/promises';
import { isAbsolute, relative, sep } from 'node:path';

/** Read an explicit private subject file; never include its contents in errors. */
export async function readPinnedSubject(path: string, repo: string): Promise<string> {
  try {
    if (!isAbsolute(path) || !isAbsolute(repo)) throw new Error();
    const original = await lstat(path);
    if (!original.isFile() || original.isSymbolicLink()) throw new Error();
    const filePath = await realpath(path);
    const rel = relative(await realpath(repo), filePath);
    if (rel === '' || (!rel.startsWith(`..${sep}`) && rel !== '..' && !isAbsolute(rel)))
      throw new Error();
    const file = await open(filePath, constants.O_RDONLY | constants.O_NOFOLLOW);
    try {
      const stat = await file.stat();
      if (
        !stat.isFile() ||
        stat.nlink !== 1 ||
        (stat.mode & 0o777) !== 0o600 ||
        stat.size > 512 ||
        (typeof process.getuid === 'function' && stat.uid !== process.getuid()) ||
        stat.ino !== original.ino ||
        stat.dev !== original.dev
      )
        throw new Error();
      const match = /^Verified subject: ([0-9]{1,255})\n$/u.exec(await file.readFile('utf8'));
      if (!match?.[1]) throw new Error();
      return match[1];
    } finally {
      await file.close();
    }
  } catch {
    throw new Error('subject file rejected');
  }
}
