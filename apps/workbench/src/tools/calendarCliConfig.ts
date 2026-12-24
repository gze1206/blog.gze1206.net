import { constants } from 'node:fs';
import { lstat, open, realpath } from 'node:fs/promises';
import { isAbsolute, relative, sep } from 'node:path';

type Input = {
  path: string;
  repoPath: string;
  expectedClientId: string;
  expectedProject: string;
  expectedEmail: string;
};

/** Read only an explicitly selected local private file; do not print its content. */
export async function readIsolatedDesktopConfig(input: Input): Promise<{
  clientId: string;
  clientSecret: string;
  email: string;
}> {
  try {
    if (
      !isAbsolute(input.path) ||
      !isAbsolute(input.repoPath) ||
      !/^[A-Za-z0-9-]+\.apps\.googleusercontent\.com$/u.test(input.expectedClientId) ||
      !/^[a-z][a-z0-9-]{4,61}[a-z0-9]$/u.test(input.expectedProject) ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(input.expectedEmail)
    )
      throw new Error();
    const original = await lstat(input.path);
    if (!original.isFile() || original.isSymbolicLink()) throw new Error();
    const filePath = await realpath(input.path);
    const repo = await realpath(input.repoPath);
    const rel = relative(repo, filePath);
    if (rel === '' || (!rel.startsWith(`..${sep}`) && rel !== '..' && !isAbsolute(rel)))
      throw new Error();
    const file = await open(filePath, constants.O_RDONLY | constants.O_NOFOLLOW);
    try {
      const stat = await file.stat();
      if (
        !stat.isFile() ||
        stat.nlink !== 1 ||
        stat.size > 65536 ||
        (stat.mode & 0o077) !== 0 ||
        (typeof process.getuid === 'function' && stat.uid !== process.getuid()) ||
        stat.ino !== original.ino ||
        stat.dev !== original.dev
      )
        throw new Error();
      const data: unknown = JSON.parse(await file.readFile('utf8'));
      if (
        !data ||
        typeof data !== 'object' ||
        !('installed' in data) ||
        !data.installed ||
        typeof data.installed !== 'object'
      )
        throw new Error();
      const installed = data.installed as Record<string, unknown>;
      if (
        installed.client_id !== input.expectedClientId ||
        installed.project_id !== input.expectedProject ||
        typeof installed.client_secret !== 'string' ||
        !/^[\x21-\x7e]{1,512}$/u.test(installed.client_secret)
      )
        throw new Error();
      return {
        clientId: input.expectedClientId,
        clientSecret: installed.client_secret,
        email: input.expectedEmail,
      };
    } finally {
      await file.close();
    }
  } catch {
    throw new Error('isolated config rejected');
  }
}
