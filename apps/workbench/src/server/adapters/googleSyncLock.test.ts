import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { withGoogleSyncLock } from './googleSyncLock.js';

it('GH-208 AC-4 refuses a concurrent sync and releases the lock on completion', async () => {
  const root = await mkdtemp(join(tmpdir(), 'gh208-sync-lock-'));
  try {
    let release = () => {};
    const wait = new Promise<void>((resolve) => {
      release = resolve;
    });
    const task = vi.fn(async () => {
      await wait;
      return 'done';
    });
    const first = withGoogleSyncLock(root, task);
    await vi.waitFor(() => expect(task).toHaveBeenCalledOnce());
    const other = vi.fn(async () => 'other');
    await expect(withGoogleSyncLock(root, other)).rejects.toThrow();
    expect(other).not.toHaveBeenCalled();
    release();
    expect(await first).toBe('done');
    expect(await withGoogleSyncLock(root, other)).toBe('other');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it('GH-208 AC-4 releases the sync lock when its owning process is killed', async () => {
  const root = await mkdtemp(join(tmpdir(), 'gh208-sync-kill-'));
  try {
    const fixture = fileURLToPath(new URL('./googleSyncLock.fixture.mjs', import.meta.url));
    const child = spawnSync(process.execPath, ['--import', 'tsx', fixture, root], {
      timeout: 15_000,
    });
    expect(child.signal).toBe('SIGKILL');
    expect(await withGoogleSyncLock(root, async () => 'recovered')).toBe('recovered');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}, 20_000);
