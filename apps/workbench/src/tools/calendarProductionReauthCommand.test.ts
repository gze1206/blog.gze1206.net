import { expect, it, vi } from 'vitest';
import { runProductionReauthCommand } from './calendarProductionReauthCommand.js';

it('GH-208 AC-2 requires explicit reauthorization arguments', async () => {
  const run = vi.fn().mockResolvedValue(undefined);
  await expect(runProductionReauthCommand([], run)).rejects.toThrow();
  expect(run).not.toHaveBeenCalled();
  await runProductionReauthCommand(
    [
      '--reauthorize-production',
      '--client-id',
      'client',
      '--project',
      'project',
      '--subject-file',
      '/subject',
    ],
    run,
  );
  expect(run).toHaveBeenCalledWith({
    clientId: 'client',
    project: 'project',
    subjectFile: '/subject',
  });
});
