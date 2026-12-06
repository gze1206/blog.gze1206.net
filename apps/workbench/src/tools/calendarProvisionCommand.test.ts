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
});
