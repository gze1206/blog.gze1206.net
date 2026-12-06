import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { runProvisionCommand } from './calendarProvisionCommand.js';

describe('NOR-258 AC-39 explicit provision command', () => {
  it.each([[], ['--dry-run'], ['--provision-isolated'], ['--provision-isolated', '--unsafe']])(
    'rejects unselected or incomplete invocation',
    async (...args) => {
      const run = vi.fn();
      await expect(runProvisionCommand(args, { run })).rejects.toThrow();
      expect(run).not.toHaveBeenCalled();
    },
  );
  it('accepts exactly the explicit provision flags', async () => {
    const run = vi.fn(async () => {});
    const args = [
      '--provision-isolated',
      '--credentials',
      '/fixture/credentials',
      '--client-id',
      'fixture',
      '--project',
      'fixture',
      '--email',
      'fixture',
      '--subject-file',
      '/fixture/subject',
    ];
    await expect(runProvisionCommand(args, { run })).resolves.toBeUndefined();
    expect(run).toHaveBeenCalledOnce();
  });
  it('actual entry point refuses default invocation without network', async () => {
    const file = fileURLToPath(new URL('./calendarProvisionCli.ts', import.meta.url));
    const result = await new Promise<{ code: number | null; stdout: string; stderr: string }>(
      (done) => {
        execFile(process.execPath, ['--import', 'tsx', file], (error, stdout, stderr) => {
          done({ code: typeof error?.code === 'number' ? error.code : null, stdout, stderr });
        });
      },
    );
    expect(result.code).toBe(1);
    expect(result.stdout).toBe('');
    expect(result.stderr).toContain('provision stopped');
  });
});
