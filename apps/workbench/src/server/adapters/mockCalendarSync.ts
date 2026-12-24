import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { planChange, stableRemoteId, type Snapshot } from '../../core/calendarSync/model.js';
import { ConflictError, type VersionedRemote } from '../../core/calendarSync/recovery.js';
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
  if (!before || before.deleted || !before.sync || before.pending !== null || before.lifecycle)
    return 'unsupported';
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

/** FakeVersionedRemote receipts are a test-only contract and are not a Google guarantee. */
export async function pushLinkedEvent(
  store: UnifiedScheduleStore,
  remote: VersionedRemote,
  id: string,
): Promise<'pushed' | 'unchanged' | 'conflict' | 'uncertain' | 'stale' | 'unsupported'> {
  const prepared = await store.runExclusive(async (tx) => {
    const entry = await tx.inspect(id);
    if (!entry || !entry.sync) return { kind: 'unsupported' as const };
    if (entry.lifecycle || entry.remoteDeleted) return { kind: 'unsupported' as const };
    if (entry.outbox) {
      if (entry.outbox.transport === 'google') return { kind: 'unsupported' as const };
      if (
        entry.sync.id !== entry.outbox.remoteId ||
        entry.sync.etag !== entry.outbox.etag ||
        entry.sync.base !== entry.outbox.base
      )
        return { kind: 'stale' as const };
      return { kind: 'ready' as const, intent: entry.outbox };
    }
    if (entry.deleted || (entry.pending !== null && entry.pending !== 'update'))
      return { kind: 'unsupported' as const };
    const local = await tx.read(id);
    if (!local || local.repeat || local.exceptions.length !== 0)
      return { kind: 'unsupported' as const };
    const base = snapshotSchema.parse(JSON.parse(entry.sync.base));
    const value = snapshot(local);
    if (planChange(base, value, base).kind === 'unchanged') {
      await tx.setPending(id, null);
      return { kind: 'unchanged' as const };
    }
    const intent = {
      key: randomUUID(),
      revision: entry.revision,
      remoteId: entry.sync.id,
      etag: entry.sync.etag,
      base: entry.sync.base,
      value: JSON.stringify(value),
    };
    await tx.setOutbox(id, intent);
    await tx.setPending(id, 'update');
    return { kind: 'ready' as const, intent };
  });
  if (prepared.kind !== 'ready') return prepared.kind;
  const intent = prepared.intent;
  const value = snapshotSchema.parse(JSON.parse(intent.value));
  const base = snapshotSchema.parse(JSON.parse(intent.base));
  if (!(await remote.hasReceipt(intent.key))) {
    const existing = await remote.get(intent.remoteId);
    if (
      !existing ||
      existing.etag !== intent.etag ||
      planChange(base, existing.value, base).kind !== 'unchanged'
    )
      return 'conflict';
    try {
      await remote.update(intent.remoteId, value, intent.etag, intent.key);
    } catch (error) {
      if (!(error instanceof ConflictError)) throw error;
      if (!(await remote.hasReceipt(intent.key))) return 'conflict';
    }
  }
  if (!(await remote.hasReceipt(intent.key))) return 'uncertain';
  const confirmed = await remote.get(intent.remoteId);
  if (!confirmed || planChange(value, confirmed.value, value).kind !== 'unchanged')
    return 'conflict';
  return store.runExclusive(async (tx) => {
    const current = await tx.inspect(id);
    if (
      !current ||
      current.outbox?.key !== intent.key ||
      current.sync?.id !== intent.remoteId ||
      current.sync.etag !== intent.etag ||
      current.sync.base !== intent.base
    )
      return 'stale';
    await tx.setSync(id, { id: intent.remoteId, etag: confirmed.etag, base: intent.value });
    await tx.setPending(
      id,
      current.deleted ? 'delete' : current.revision === intent.revision ? null : 'update',
    );
    await tx.setOutbox(id, null);
    return 'pushed';
  });
}

/** Explicit opt-in for a new local event; receipts exist only on the fake remote. */
export async function createRemoteEvent(
  store: UnifiedScheduleStore,
  remote: VersionedRemote,
  id: string,
): Promise<'created' | 'unchanged' | 'conflict' | 'uncertain' | 'stale' | 'unsupported'> {
  const prepared = await store.runExclusive(async (tx) => {
    const entry = await tx.inspect(id);
    if (!entry || entry.outbox || entry.remoteDeleted) return { kind: 'unsupported' as const };
    if (entry.lifecycle?.transport === 'google') return { kind: 'unsupported' as const };
    if (entry.lifecycle)
      return entry.lifecycle.kind === 'create' && !entry.sync
        ? { kind: 'ready' as const, intent: entry.lifecycle }
        : { kind: 'stale' as const };
    if (entry.sync) return { kind: 'unchanged' as const };
    if (entry.deleted || (entry.pending !== null && entry.pending !== 'create'))
      return { kind: 'unsupported' as const };
    const local = await tx.read(id);
    if (!local || local.repeat || local.exceptions.length) return { kind: 'unsupported' as const };
    const intent = {
      kind: 'create' as const,
      key: randomUUID(),
      revision: entry.revision,
      remoteId: stableRemoteId(id),
      value: JSON.stringify(snapshot(local)),
    };
    await tx.setLifecycle(id, intent);
    await tx.setPending(id, 'create');
    return { kind: 'ready' as const, intent };
  });
  if (prepared.kind !== 'ready') return prepared.kind;
  const intent = prepared.intent;
  const value = snapshotSchema.parse(JSON.parse(intent.value));
  if (!(await remote.hasReceipt(intent.key))) {
    if (await remote.get(intent.remoteId)) return 'conflict';
    try {
      await remote.create(intent.remoteId, value, intent.key);
    } catch (error) {
      if (!(error instanceof ConflictError)) throw error;
      if (!(await remote.hasReceipt(intent.key))) return 'conflict';
    }
  }
  if (!(await remote.hasReceipt(intent.key))) return 'uncertain';
  const confirmed = await remote.get(intent.remoteId);
  if (!confirmed || planChange(value, confirmed.value, value).kind !== 'unchanged')
    return 'conflict';
  return store.runExclusive(async (tx) => {
    const current = await tx.inspect(id);
    if (!current || current.lifecycle?.key !== intent.key || current.sync) return 'stale';
    await tx.setSync(id, { id: intent.remoteId, etag: confirmed.etag, base: intent.value });
    await tx.setPending(
      id,
      current.deleted ? 'delete' : current.revision === intent.revision ? null : 'update',
    );
    await tx.setLifecycle(id, null);
    return 'created';
  });
}

/** Delete only an already-linked tombstone with its observed remote version. */
export async function deleteRemoteEvent(
  store: UnifiedScheduleStore,
  remote: VersionedRemote,
  id: string,
): Promise<'deleted' | 'unchanged' | 'conflict' | 'uncertain' | 'stale' | 'unsupported'> {
  const prepared = await store.runExclusive(async (tx) => {
    const entry = await tx.inspect(id);
    if (!entry || !entry.deleted || !entry.sync || entry.outbox)
      return { kind: 'unsupported' as const };
    if (entry.remoteDeleted) return { kind: 'unchanged' as const };
    if (entry.lifecycle?.transport === 'google') return { kind: 'unsupported' as const };
    if (entry.lifecycle) {
      if (
        entry.lifecycle.kind !== 'delete' ||
        entry.sync.id !== entry.lifecycle.remoteId ||
        entry.sync.etag !== entry.lifecycle.etag ||
        entry.sync.base !== entry.lifecycle.base
      )
        return { kind: 'stale' as const };
      return { kind: 'ready' as const, intent: entry.lifecycle };
    }
    const intent = {
      kind: 'delete' as const,
      key: randomUUID(),
      revision: entry.revision,
      remoteId: entry.sync.id,
      etag: entry.sync.etag,
      base: entry.sync.base,
    };
    await tx.setLifecycle(id, intent);
    await tx.setPending(id, 'delete');
    return { kind: 'ready' as const, intent };
  });
  if (prepared.kind !== 'ready') return prepared.kind;
  const intent = prepared.intent;
  const base = snapshotSchema.parse(JSON.parse(intent.base));
  if (!(await remote.hasReceipt(intent.key))) {
    const existing = await remote.get(intent.remoteId);
    if (
      !existing ||
      existing.etag !== intent.etag ||
      planChange(base, existing.value, base).kind !== 'unchanged'
    )
      return 'conflict';
    try {
      await remote.remove(intent.remoteId, intent.etag, intent.key);
    } catch (error) {
      if (!(error instanceof ConflictError)) throw error;
      if (!(await remote.hasReceipt(intent.key))) return 'conflict';
    }
  }
  if (!(await remote.hasReceipt(intent.key))) return 'uncertain';
  if (await remote.get(intent.remoteId)) return 'conflict';
  return store.runExclusive(async (tx) => {
    const current = await tx.inspect(id);
    if (
      !current ||
      !current.deleted ||
      current.revision !== intent.revision ||
      current.lifecycle?.key !== intent.key ||
      current.sync?.id !== intent.remoteId ||
      current.sync.etag !== intent.etag ||
      current.sync.base !== intent.base
    )
      return 'stale';
    await tx.setRemoteDeleted(id, true);
    await tx.setPending(id, null);
    await tx.setLifecycle(id, null);
    return 'deleted';
  });
}
