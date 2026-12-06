import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { runReadOnlyCommand } from './calendarReadOnlyCommand.js';

describe('NOR-258 AC-42 read-only command gate', () => {
  it.each([[], ['--dry-run'], ['--read-only'], ['--read-only', '--unsafe']])(
    'refuses default or incomplete invocation',
    async (...args) => {
      const run = vi.fn();
      await expect(runReadOnlyCommand(args, { run })).rejects.toThrow();
      expect(run).not.toHaveBeenCalled();
    },
  );
  it('runs only with exact read-only flags and returns the count', async () => {
    const args = [
      '--read-only',
      '--credentials',
      '/fixture/file',
      '--client-id',
      'fixture',
      '--project',
      'fixture',
      '--email',
      'fixture',
      '--subject-file',
      '/fixture/subject',
    ];
    const run = vi.fn(async () => 2);
    await expect(runReadOnlyCommand(args, { run })).resolves.toBe(2);
    expect(run).toHaveBeenCalledOnce();
  });
  it('actual entry point refuses default invocation', async () => {
    const file = fileURLToPath(new URL('./calendarReadOnlyCli.ts', import.meta.url));
    const result = await new Promise<{ code: number | null; stdout: string }>((done) => {
      execFile(process.execPath, ['--import', 'tsx', file], (error, stdout) =>
        done({ code: typeof error?.code === 'number' ? error.code : null, stdout }),
      );
    });
    expect(result.code).toBe(1);
    expect(result.stdout).toBe('');
  });
});
