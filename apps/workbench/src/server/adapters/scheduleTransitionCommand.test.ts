import { expect, it, vi } from 'vitest';
import { runScheduleTransitionCommand } from './scheduleTransitionCommand.js';

it('GH-208 AC-3 requires an explicit offline operation and forwards exact paths', async () => {
  const prepare = vi.fn().mockResolvedValue(undefined);
  const recover = vi.fn().mockResolvedValue(undefined);
  const snapshot = vi.fn().mockResolvedValue(undefined);
  const restore = vi.fn().mockResolvedValue(undefined);
  const restoreNew = vi.fn().mockResolvedValue(undefined);
  await expect(
    runScheduleTransitionCommand([], { prepare, recover, snapshot, restore, restoreNew }),
  ).rejects.toThrow();
  await expect(
    runScheduleTransitionCommand(
      ['--prepare', '--workspace', '/work', '--backup', '/back', '--extra'],
      { prepare, recover, snapshot, restore, restoreNew },
    ),
  ).rejects.toThrow();
  expect(prepare).not.toHaveBeenCalled();
  await runScheduleTransitionCommand(['--prepare', '--workspace', '/work', '--backup', '/back'], {
    prepare,
    recover,
    snapshot,
    restore,
    restoreNew,
  });
  await runScheduleTransitionCommand(['--recover', '--workspace', '/work', '--backup', '/back'], {
    prepare,
    recover,
    snapshot,
    restore,
    restoreNew,
  });
  expect(prepare).toHaveBeenCalledWith('/work', '/back');
  expect(recover).toHaveBeenCalledWith('/work', '/back');
  await runScheduleTransitionCommand(['--snapshot', '--workspace', '/work', '--backup', '/back'], {
    prepare,
    recover,
    snapshot,
    restore,
    restoreNew,
  });
  await runScheduleTransitionCommand(['--restore', '--workspace', '/work', '--backup', '/back'], {
    prepare,
    recover,
    snapshot,
    restore,
    restoreNew,
  });
  expect(snapshot).toHaveBeenCalledWith('/work', '/back');
  expect(restore).toHaveBeenCalledWith('/work', '/back');
  await runScheduleTransitionCommand(
    ['--restore-new', '--workspace', '/work', '--backup', '/back'],
    { prepare, recover, snapshot, restore, restoreNew },
  );
  expect(restoreNew).toHaveBeenCalledWith('/work', '/back');
});
