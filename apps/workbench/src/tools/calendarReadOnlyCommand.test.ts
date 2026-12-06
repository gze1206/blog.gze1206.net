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
});
