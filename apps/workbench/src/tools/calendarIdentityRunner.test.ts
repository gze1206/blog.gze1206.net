import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { runIdentityCommand } from './calendarIdentityRunner.js';

describe('NOR-258 AC-32 explicit isolated identity CLI', () => {
  it.each([[], ['--confirm-identity'], ['--dry-run'], ['--confirm-identity', '--unsafe']])(
    'rejects incomplete or unselected operation',
    async (...args) => {
      const run = vi.fn();
      await expect(runIdentityCommand(args, { run })).rejects.toThrow();
      expect(run).not.toHaveBeenCalled();
    },
  );
  it('invokes the selected identity mode only with exact arguments', async () => {
    const run = vi.fn(async () => 'fixture-subject');
    const args = [
      '--confirm-identity',
      '--credentials',
      '/fixture/private.json',
      '--client-id',
      'fixture-client',
      '--project',
      'fixture-project',
      '--email',
      'fixture@example.test',
    ];
    await expect(runIdentityCommand(args, { run })).resolves.toBe('fixture-subject');
    expect(run).toHaveBeenCalledOnce();
  });
  it('rejects the actual entry point by default', async () => {
    const file = fileURLToPath(new URL('./calendarIdentityCli.ts', import.meta.url));
    const result = await new Promise<{ code: number | null; stdout: string; stderr: string }>(
      (resolve) => {
        execFile(process.execPath, ['--import', 'tsx', file], (error, stdout, stderr) => {
          resolve({ code: typeof error?.code === 'number' ? error.code : null, stdout, stderr });
        });
      },
    );
    expect(result.code).toBe(1);
    expect(result.stdout).toBe('');
    expect(result.stderr).toContain('not explicitly selected');
  });
});
