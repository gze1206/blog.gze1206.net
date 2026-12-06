import { mkdtemp, mkdir, rm, writeFile, chmod, symlink, readFile, stat } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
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
  it.each(['success', 'failure'] as const)(
    'runbook capture %s uses a private file and cleans failures',
    async (mode) => {
      const doc = await readFile(
        fileURLToPath(
          new URL(
            '../../../../docs/runbooks/NOR-258-isolated-calendar-verification.md',
            import.meta.url,
          ),
        ),
        'utf8',
      );
      const match = doc.match(/if CALENDAR_TEST_SUBJECT_DIR=\$\(mktemp[\s\S]*?\nfi\n```/u);
      if (!match) throw new Error('missing capture block');
      const block = match[0]
        .slice(0, -4)
        .replace(
          'mktemp -d /private/tmp/calendar-identity.XXXXXXXX',
          'mktemp -d "$FIXTURE_ROOT/calendar-identity.XXXXXXXX"',
        )
        .replace(
          /pnpm --filter @gze1206\/workbench exec tsx src\/tools\/calendarIdentityCli.ts[^\n]* > "\$CALENDAR_TEST_SUBJECT_FILE"/u,
          'fixture_identity > "$CALENDAR_TEST_SUBJECT_FILE"',
        );
      const script = `fixture_identity() { printf 'Verified subject: 123456789\\n'; [ "$FIXTURE_MODE" = success ]; }\n${block}\nprintf 'FILE=%s\\n' "$CALENDAR_TEST_SUBJECT_FILE"`;
      const result = await promisify(execFile)(
        process.platform === 'darwin' ? '/bin/zsh' : '/bin/sh',
        ['-c', script],
        {
          env: { ...process.env, FIXTURE_ROOT: root, FIXTURE_MODE: mode },
        },
      );
      expect(result.stdout).not.toContain('123456789');
      const capture = /FILE=(.+)/u.exec(result.stdout)?.[1];
      if (!capture) throw new Error('missing fixture path');
      if (mode === 'success') {
        expect((await stat(capture)).mode & 0o777).toBe(0o600);
        await expect(readPinnedSubject(capture, repo)).resolves.toBe('123456789');
      } else await expect(stat(capture)).rejects.toThrow();
    },
  );
});
