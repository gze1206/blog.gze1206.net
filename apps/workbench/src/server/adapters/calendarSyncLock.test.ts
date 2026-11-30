import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { acquireCalendarSyncLock } from './calendarSyncLock.js';

const fixture = fileURLToPath(new URL('./calendarSyncLock.fixture.mjs', import.meta.url));

describe('NOR-258 separate sync lock', () => {
  it('NOR-258 AC-12: releases on close without deleting the lock file', async () => {
    const directory = await mkdtemp(path.join(tmpdir(), 'sync-lock-'));
    try {
      const file = path.join(directory, 'lock.db');
      const release = acquireCalendarSyncLock(file);
      expect(() => acquireCalendarSyncLock(file)).toThrow();
      release();
      await expect(stat(file)).resolves.toBeDefined();
      acquireCalendarSyncLock(file)();
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
  it('NOR-258 AC-12: rejects in-memory and relative identities', () => {
    expect(() => acquireCalendarSyncLock(':memory:')).toThrow();
    expect(() => acquireCalendarSyncLock('relative.db')).toThrow();
  });
  it('NOR-258 AC-12: independent process is blocked until holder is SIGKILLed', async () => {
    const directory = await mkdtemp(path.join(tmpdir(), 'sync-lock-'));
    const file = path.join(directory, 'lock.db');
    const child = spawn(process.execPath, ['--import', 'tsx', fixture, 'hold', file], {
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    try {
      const [data] = await once(child.stdout, 'data');
      expect(String(data)).toContain('READY');
      const check = () =>
        spawnSync(process.execPath, ['--import', 'tsx', fixture, 'probe', file], {
          encoding: 'utf8',
          timeout: 5000,
        });
      expect(check().status).toBe(2);
      const exit = once(child, 'exit');
      child.kill('SIGKILL');
      await exit;
      await expect(stat(file)).resolves.toBeDefined();
      expect(check().status).toBe(0);
    } finally {
      if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
      await rm(directory, { recursive: true, force: true });
    }
  }, 15000);
});
