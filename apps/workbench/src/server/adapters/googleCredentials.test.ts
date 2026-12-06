import { mkdtemp, mkdir, rename, writeFile, chmod, symlink, rm } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  createGoogleCredentials,
  readGoogleCredentials,
  replaceGoogleCredentials,
} from './googleCredentials.js';

const dirs: string[] = [];
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});
async function fixture(mode = 0o600) {
  const dir = await mkdtemp(join(homedir(), '.gh208-'));
  dirs.push(dir);
  const file = join(dir, 'credentials.json');
  await writeFile(
    file,
    JSON.stringify({
      clientId: 'test.apps.googleusercontent.com',
      clientSecret: 'secret',
      refreshToken: 'refresh',
      subject: 'synthetic-subject',
    }),
    { mode },
  );
  await chmod(file, mode);
  return { dir, file };
}
describe('GH-208 AC-2 private Google credentials', () => {
  it('reads an owner-only regular file from a private directory', async () => {
    const { file } = await fixture();
    expect(await readGoogleCredentials(file)).toEqual({
      clientId: 'test.apps.googleusercontent.com',
      clientSecret: 'secret',
      refreshToken: 'refresh',
      subject: 'synthetic-subject',
    });
  });
  it('rejects paths containing parent traversal components', async () => {
    const { dir } = await fixture();
    await mkdir(join(dir, 'nested'), { mode: 0o700 });
    await expect(readGoogleCredentials(`${dir}/nested/../credentials.json`)).rejects.toThrow(
      'Google credentials rejected',
    );
  });
  it('rejects a writable ancestor directory', async () => {
    const { dir, file } = await fixture();
    const nested = join(dir, 'nested');
    await mkdir(nested, { mode: 0o700 });
    const nestedFile = join(nested, 'credentials.json');
    await rename(file, nestedFile);
    await chmod(dir, 0o770);
    await expect(readGoogleCredentials(nestedFile)).rejects.toThrow('Google credentials rejected');
  });
  it('rejects group-readable files and symlinks without exposing content', async () => {
    const insecure = await fixture(0o640);
    await expect(readGoogleCredentials(insecure.file)).rejects.toThrow(
      'Google credentials rejected',
    );
    const safe = await fixture();
    const link = join(safe.dir, 'link.json');
    await symlink(safe.file, link);
    await expect(readGoogleCredentials(link)).rejects.toThrow('Google credentials rejected');
  });
});

it('GH-208 AC-2 creates private credentials once without overwriting existing data', async () => {
  const dir = await mkdtemp(join(homedir(), '.gh208-'));
  dirs.push(dir);
  const file = join(dir, 'new.json');
  const value = {
    clientId: 'test.apps.googleusercontent.com',
    clientSecret: 'secret',
    refreshToken: 'refresh',
    subject: 'synthetic-subject',
  };
  await createGoogleCredentials(file, value);
  expect(await readGoogleCredentials(file)).toEqual(value);
  await expect(
    createGoogleCredentials(file, { ...value, refreshToken: 'replacement' }),
  ).rejects.toThrow('Google credentials rejected');
  expect(await readGoogleCredentials(file)).toEqual(value);
});

it('GH-208 AC-2 rotates only the pinned account credentials and rejects stale replacement', async () => {
  const { file } = await fixture();
  const previous = await readGoogleCredentials(file);
  const next = { ...previous, refreshToken: 'new-refresh' };
  await expect(
    replaceGoogleCredentials(file, { ...previous, subject: 'other' }, next),
  ).rejects.toThrow();
  expect(await readGoogleCredentials(file)).toEqual(previous);
  await replaceGoogleCredentials(file, previous, next);
  expect(await readGoogleCredentials(file)).toEqual(next);
  await expect(replaceGoogleCredentials(file, previous, next)).rejects.toThrow();
});
