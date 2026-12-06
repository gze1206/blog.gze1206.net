import { mkdtemp, mkdir, rm, writeFile, symlink, chmod } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readIsolatedDesktopConfig } from './calendarCliConfig.js';

let root: string;
let repo: string;
let path: string;
const clientId = '123-example.apps.googleusercontent.com';
const input = () => ({
  path,
  repoPath: repo,
  expectedClientId: clientId,
  expectedProject: 'fixture-project',
  expectedEmail: 'fixture@example.test',
});
const json = () =>
  JSON.stringify({
    installed: {
      client_id: clientId,
      client_secret: 'fixture-secret',
      project_id: 'fixture-project',
    },
  });
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'cli-config-'));
  repo = join(root, 'repo');
  await mkdir(repo);
  path = join(root, 'desktop.json');
  await writeFile(path, json(), { mode: 0o600 });
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});
describe('NOR-258 AC-30 isolated desktop config', () => {
  it('reads a selected private Desktop file outside the repo', async () => {
    await expect(readIsolatedDesktopConfig(input())).resolves.toEqual({
      clientId,
      clientSecret: 'fixture-secret',
      email: 'fixture@example.test',
    });
  });
  it.each([
    'mismatch-client',
    'mismatch-project',
    'bad-email',
    'public-file',
    'repo-file',
    'symlink',
  ] as const)('refuses %s without exposing secrets', async (kind) => {
    const options = input();
    if (kind === 'mismatch-client') options.expectedClientId = 'other';
    if (kind === 'mismatch-project') options.expectedProject = 'other';
    if (kind === 'bad-email') options.expectedEmail = 'not-email';
    if (kind === 'public-file') await chmod(path, 0o644);
    if (kind === 'repo-file') {
      options.path = join(repo, 'desktop.json');
      await writeFile(options.path, json(), { mode: 0o600 });
    }
    if (kind === 'symlink') {
      options.path = join(root, 'link');
      await symlink(path, options.path);
    }
    await expect(readIsolatedDesktopConfig(options)).rejects.toThrow('isolated config rejected');
  });
});
