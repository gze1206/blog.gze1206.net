import { z } from 'zod';
import { planChange, type Snapshot } from '../../core/calendarSync/model.js';
import type { VersionedRemote } from '../../core/calendarSync/recovery.js';
import { validateEventInput, type ScheduleEvent } from '../../core/schedule/event.js';
import type { UnifiedScheduleStore } from './unifiedScheduleStore.js';

const snapshotSchema = z
  .object({
    title: z.string(),
    date: z.string(),
    endDate: z.string().optional(),
    time: z.string().optional(),
    endTime: z.string().optional(),
    location: z.string().optional(),
    notes: z.string(),
  })
  .strict();

function snapshot(event: ScheduleEvent): Snapshot {
  return {
    title: event.title,
    date: event.date,
    ...(event.endDate === undefined ? {} : { endDate: event.endDate }),
    ...(event.time === undefined ? {} : { time: event.time }),
    ...(event.endTime === undefined ? {} : { endTime: event.endTime }),
    ...(event.location === undefined ? {} : { location: event.location }),
    notes: event.notes,
  };
}

/** Explicit test-only composition; no network, OAuth, scheduler or production wiring. */
export async function pullLinkedEvent(
  store: UnifiedScheduleStore,
  remote: VersionedRemote,
  id: string,
): Promise<'pulled' | 'unchanged' | 'stale' | 'unsupported'> {
  const before = await store.inspect(id);
  if (!before || before.deleted || !before.sync || before.pending !== null) return 'unsupported';
  const sync = before.sync;
  const local = await store.read(id);
  if (!local || local.repeat || local.exceptions.length !== 0) return 'unsupported';
  const base = snapshotSchema.parse(JSON.parse(sync.base));
  const fetched = await remote.get(sync.id);
  if (!fetched) return 'unsupported';
  const value = snapshotSchema.parse(fetched.value);
  const plan = planChange(base, snapshot(local), value);
  if (plan.kind === 'unchanged') return 'unchanged';
  if (plan.kind !== 'pull') return 'unsupported';
  const next = { id, ...validateEventInput({ ...value, completed: local.completed }) };
  if (planChange(value, snapshot(next), value).kind !== 'unchanged') return 'unsupported';
  return store.runExclusive(async (tx) => {
    const current = await tx.inspect(id);
    if (
      !current ||
      current.revision !== before.revision ||
      current.pending !== null ||
      current.sync?.id !== sync.id ||
      current.sync?.etag !== sync.etag ||
      current.sync?.base !== sync.base
    )
      return 'stale';
    if (!(await tx.applyRemoteIfRevision(id, before.revision, next))) return 'stale';
    await tx.setSync(id, { id: sync.id, etag: fetched.etag, base: JSON.stringify(value) });
    await tx.setPending(id, null);
    return 'pulled';
  });
}
