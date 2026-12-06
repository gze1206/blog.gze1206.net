import { constants } from 'node:fs';
import { lstat, open, rename, unlink } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { dirname, isAbsolute, join, parse, resolve, sep } from 'node:path';
import { z } from 'zod';

const schema = z
  .object({
    clientId: z.string().regex(/^[A-Za-z0-9-]+\.apps\.googleusercontent\.com$/u),
    clientSecret: z.string().regex(/^[\x21-\x7e]{1,4096}$/u),
    refreshToken: z.string().regex(/^[\x21-\x7e]{1,4096}$/u),
    subject: z.string().regex(/^[\x21-\x7e]{1,255}$/u),
  })
  .strict();
type Credentials = z.infer<typeof schema>;

/** Same UID and root must be trusted not to replace ancestors during access. */
async function openPrivateDirectory(path: string) {
  if (!isAbsolute(path) || resolve(path) !== path || typeof process.getuid !== 'function')
    throw new Error();
  const uid = process.getuid();
  const directoryPath = dirname(path);
  const root = parse(directoryPath).root;
  let current = root;
  for (const component of directoryPath.slice(root.length).split(sep).filter(Boolean)) {
    current = join(current, component);
    const stat = await lstat(current);
    if (!stat.isDirectory() || (stat.uid !== 0 && stat.uid !== uid) || (stat.mode & 0o022) !== 0)
      throw new Error();
  }
  const directory = await open(
    directoryPath,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_DIRECTORY,
  );
  try {
    const stat = await directory.stat();
    if (!stat.isDirectory() || stat.uid !== uid || (stat.mode & 0o077) !== 0) throw new Error();
    return { directory, directoryPath, stat };
  } catch (error) {
    await directory.close();
    throw error;
  }
}

export async function readGoogleCredentials(path: string): Promise<Credentials> {
  try {
    const { directory, directoryPath, stat } = await openPrivateDirectory(path);
    try {
      const file = await open(
        path,
        constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
      );
      try {
        const after = await lstat(directoryPath);
        const fileStat = await file.stat();
        if (
          after.ino !== stat.ino ||
          after.dev !== stat.dev ||
          !fileStat.isFile() ||
          fileStat.uid !== process.getuid?.() ||
          (fileStat.mode & 0o077) !== 0 ||
          fileStat.size > 16_384
        )
          throw new Error();
        const buffer = Buffer.alloc(16_385);
        const { bytesRead } = await file.read(buffer, 0, buffer.length, 0);
        if (bytesRead > 16_384) throw new Error();
        return schema.parse(
          JSON.parse(
            new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(0, bytesRead)),
          ),
        );
      } finally {
        await file.close();
      }
    } finally {
      await directory.close();
    }
  } catch {
    throw new Error('Google credentials rejected');
  }
}

/** A partial file is left in place on failure so retries never overwrite it. */
export async function createGoogleCredentials(path: string, input: Credentials): Promise<void> {
  try {
    const value = schema.parse(input);
    const { directory, directoryPath, stat } = await openPrivateDirectory(path);
    try {
      const file = await open(
        path,
        constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW,
        0o600,
      );
      try {
        const after = await lstat(directoryPath);
        const fileStat = await file.stat();
        if (
          after.ino !== stat.ino ||
          after.dev !== stat.dev ||
          !fileStat.isFile() ||
          fileStat.uid !== process.getuid?.() ||
          (fileStat.mode & 0o077) !== 0
        )
          throw new Error();
        await file.writeFile(JSON.stringify(value), 'utf8');
        await file.sync();
      } finally {
        await file.close();
      }
      await directory.sync();
    } finally {
      await directory.close();
    }
  } catch {
    throw new Error('Google credentials rejected');
  }
}

/** Caller must serialize credential rotation and stop other writers of this profile. */
export async function replaceGoogleCredentials(
  path: string,
  expected: Credentials,
  input: Credentials,
): Promise<void> {
  let temporary: string | undefined;
  try {
    const before = schema.parse(expected);
    const next = schema.parse(input);
    if (
      before.clientId !== next.clientId ||
      before.subject !== next.subject ||
      before.clientSecret !== next.clientSecret
    )
      throw new Error();
    if (JSON.stringify(await readGoogleCredentials(path)) !== JSON.stringify(before))
      throw new Error();
    const { directory, directoryPath, stat } = await openPrivateDirectory(path);
    const lockPath = join(directoryPath, '.credentials-rotation.lock');
    let lock;
    try {
      lock = await open(
        lockPath,
        constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW,
        0o600,
      );
      temporary = join(directoryPath, `.credentials-${randomUUID()}.tmp`);
      await createGoogleCredentials(temporary, next);
      const after = await lstat(directoryPath);
      if (
        after.ino !== stat.ino ||
        after.dev !== stat.dev ||
        JSON.stringify(await readGoogleCredentials(path)) !== JSON.stringify(before)
      )
        throw new Error();
      await rename(temporary, path);
      temporary = undefined;
      await directory.sync();
    } finally {
      if (lock) {
        await lock.close();
        await unlink(lockPath);
      }
      await directory.close();
    }
  } catch {
    if (temporary) await unlink(temporary).catch(() => undefined);
    throw new Error('Google credentials rejected');
  }
}
