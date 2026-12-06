import { mkdtemp, mkdir, rm, writeFile, chmod, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readPinnedSubject } from './calendarSubjectFile.js';
let root: string;
let repo: string;
let file: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'fixture-subject-'));
  repo = join(root, 'repo');
  await mkdir(repo);
  file = join(root, 'subject');
  await writeFile(file, 'Verified subject: 123456789\n', { mode: 0o600 });
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});
describe('NOR-258 AC-35 private subject boundary', () => {
  it('accepts one private subject from the identity CLI', async () => {
    await expect(readPinnedSubject(file, repo)).resolves.toBe('123456789');
  });
  it.each(['repo', 'permissions', 'symlink', 'malformed', 'duplicate'] as const)(
    'rejects %s without echoing contents',
    async (kind) => {
      if (kind === 'repo') {
        file = join(repo, 'subject');
        await writeFile(file, 'Verified subject: 123456789\n', { mode: 0o600 });
      }
      if (kind === 'permissions') await chmod(file, 0o644);
      if (kind === 'symlink') {
        const link = join(root, 'link');
        await symlink(file, link);
        file = link;
      }
      if (kind === 'malformed') await writeFile(file, 'fixture-secret');
      if (kind === 'duplicate')
        await writeFile(file, 'Verified subject: 123456789\nVerified subject: 123456789\n');
      await expect(readPinnedSubject(file, repo)).rejects.toThrow('subject file rejected');
    },
  );
});
