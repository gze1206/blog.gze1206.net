import { expect, it, vi } from 'vitest';
import { runProductionProvisionCommand } from './calendarProductionProvisionCommand.js';

it('GH-208 AC-2 requires the explicit production provisioning arguments', async () => {
  const run = vi.fn(async (_args: readonly string[]) => {});
  await expect(runProductionProvisionCommand([], { run })).rejects.toThrow();
  await expect(
    runProductionProvisionCommand(['--provision-production'], { run }),
  ).rejects.toThrow();
  expect(run).not.toHaveBeenCalled();
  const args = [
    '--provision-production',
    '--credentials',
    '/private/client.json',
    '--client-id',
    'client',
    '--project',
    'project',
    '--email',
    'person@example.test',
    '--subject-file',
    '/private/subject',
  ];
  await runProductionProvisionCommand(args, { run });
  expect(run).toHaveBeenCalledOnce();
});
