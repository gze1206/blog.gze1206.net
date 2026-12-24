import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { validateEventInput } from '../../core/schedule/event.js';
import { UnifiedScheduleStore } from './unifiedScheduleStore.js';

it('GH-208 AC-4 enumerates active events and linked deletions after restart', async () => {
  const root = await mkdtemp(join(tmpdir(), 'gh208-candidates-'));
  const ids = [
    '01ARZ3NDEKTSV4RRFFQ69G5FAV',
    '01ARZ3NDEKTSV4RRFFQ69G5FAW',
    '01ARZ3NDEKTSV4RRFFQ69G5FAX',
  ];
  try {
    const store = new UnifiedScheduleStore(root);
    await store.migrate();
    const linked = ids[1];
    const deleted = ids[2];
    if (!linked || !deleted) throw new Error('missing ids');
    await store.runExclusive(async (tx) => {
      for (const id of ids)
        await tx.write({ id, ...validateEventInput({ title: 'local', date: '2026-12-01' }) });
      await tx.setSync(linked, { id: 'remote-id', etag: '"v1"', base: '{}' });
      await tx.remove(linked);
      await tx.remove(deleted);
    });
    expect(await new UnifiedScheduleStore(root).listGoogleCandidates()).toEqual(ids.slice(0, 2));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
