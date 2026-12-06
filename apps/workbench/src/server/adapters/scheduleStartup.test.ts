import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { createScheduleStoreForStartup } from './scheduleStartup.js';
import { UnifiedScheduleStore } from './unifiedScheduleStore.js';
import { ServerScheduleStore } from './scheduleStore.js';

it('GH-208 AC-5 switches to unified state regardless of sync enablement and requires migration before enabling', async () => {
  const root = await mkdtemp(join(tmpdir(), 'schedule-startup-'));
  try {
    expect(await createScheduleStoreForStartup(root, false)).toBeInstanceOf(ServerScheduleStore);
    await expect(createScheduleStoreForStartup(root, true)).rejects.toThrow();
    await new UnifiedScheduleStore(root).migrate();
    expect(await createScheduleStoreForStartup(root, false)).toBeInstanceOf(UnifiedScheduleStore);
    await expect(createScheduleStoreForStartup(root, true)).rejects.toThrow();
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
