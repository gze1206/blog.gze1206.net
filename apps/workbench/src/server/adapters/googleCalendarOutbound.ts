import { randomUUID } from 'node:crypto';
import { stableRemoteId, planChange, type Snapshot } from '../../core/calendarSync/model.js';
import { validateEventInput, type ScheduleEvent } from '../../core/schedule/event.js';
import { GoogleCalendarError, type GoogleCalendarHttp } from './googleCalendarHttp.js';
import type { UnifiedScheduleStore } from './unifiedScheduleStore.js';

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

/** Test composition: no fake receipt is accepted as a Google success proof. */
export async function sendGoogleEvent(
  store: UnifiedScheduleStore,
  provider: GoogleCalendarHttp,
  id: string,
  options: { recoveryOnly?: boolean; confirmMissingDeletes?: boolean } = {},
): Promise<'sent' | 'unchanged' | 'conflict' | 'uncertain' | 'stale' | 'unsupported'> {
  const prepared = await store.runExclusive(async (tx) => {
    const entry = await tx.inspect(id);
    if (!entry) return { kind: 'unsupported' as const };
    if (await tx.hasUnresolvedConflict(id)) return { kind: 'conflict' as const };
    if (entry.sync) {
      const binding = await tx.getGoogleBinding(provider.calendarId, entry.sync.id);
      if (binding?.missing) return { kind: 'uncertain' as const };
    }
    if (entry.lifecycle) {
      if (
        entry.lifecycle.transport !== 'google' ||
        !entry.lifecycle.attempted ||
        entry.lifecycle.calendarId !== provider.calendarId
      )
        return { kind: 'unsupported' as const };
      if (entry.lifecycle.kind === 'create')
        return { kind: 'create' as const, intent: entry.lifecycle, fresh: false };
      return { kind: 'delete' as const, intent: entry.lifecycle, fresh: false };
    }
    if (entry.outbox) {
      if (
        entry.outbox.transport !== 'google' ||
        !entry.outbox.attempted ||
        entry.outbox.calendarId !== provider.calendarId
      )
        return { kind: 'unsupported' as const };
      return { kind: 'update' as const, intent: entry.outbox, fresh: false };
    }
    if (options.recoveryOnly) return { kind: 'unchanged' as const };
    if (entry.remoteDeleted) return { kind: 'unchanged' as const };
    if (entry.sync) {
      const binding = await tx.getGoogleBinding(provider.calendarId, entry.sync.id);
      if (!binding || binding.localId !== id) return { kind: 'unsupported' as const };
      if (entry.deleted) {
        const intent = {
          kind: 'delete' as const,
          key: randomUUID(),
          revision: entry.revision,
          remoteId: entry.sync.id,
          etag: entry.sync.etag,
          base: entry.sync.base,
          transport: 'google' as const,
          attempted: true,
          calendarId: provider.calendarId,
        };
        await tx.setLifecycle(id, intent);
        await tx.setPending(id, 'delete');
        return { kind: 'delete' as const, intent, fresh: true };
      }
      const local = await tx.read(id);
      if (!local || local.repeat || local.exceptions.length)
        return { kind: 'unsupported' as const };
      const value = JSON.stringify(snapshot(local));
      const baseline = JSON.parse(entry.sync.base) as Snapshot;
      if (planChange(baseline, snapshot(local), baseline).kind === 'unchanged')
        return { kind: 'unchanged' as const };
      const intent = {
        key: randomUUID(),
        revision: entry.revision,
        remoteId: entry.sync.id,
        etag: entry.sync.etag,
        base: entry.sync.base,
        value,
        transport: 'google' as const,
        attempted: true,
        calendarId: provider.calendarId,
      };
      await tx.setOutbox(id, intent);
      await tx.setPending(id, 'update');
      return { kind: 'update' as const, intent, fresh: true };
    }
    if (entry.deleted) return { kind: 'unsupported' as const };
    const local = await tx.read(id);
    if (!local || local.repeat || local.exceptions.length) return { kind: 'unsupported' as const };
    const intent = {
      kind: 'create' as const,
      key: randomUUID(),
      revision: entry.revision,
      remoteId: entry.recreateRemoteId ?? stableRemoteId(id),
      value: JSON.stringify(snapshot(local)),
      transport: 'google' as const,
      attempted: true,
      calendarId: provider.calendarId,
    };
    await tx.setLifecycle(id, intent);
    await tx.setPending(id, 'create');
    return { kind: 'create' as const, intent, fresh: true };
  });
  if (
    prepared.kind === 'unsupported' ||
    prepared.kind === 'conflict' ||
    prepared.kind === 'unchanged' ||
    prepared.kind === 'uncertain'
  )
    return prepared.kind;
  const { intent } = prepared;
  if (
    !prepared.fresh &&
    (prepared.kind === 'update' || (prepared.kind === 'delete' && !options.confirmMissingDeletes))
  )
    return 'uncertain';
  try {
    if (prepared.kind === 'create') {
      const value = validateEventInput(JSON.parse(prepared.intent.value));
      const result = prepared.fresh
        ? await provider.insert(id, value, intent.remoteId)
        : await provider.confirmInsert(id, value, intent.remoteId);
      if (result.kind !== 'event') return 'uncertain';
      return store.runExclusive(async (tx) => {
        const current = await tx.inspect(id);
        if (!current || current.lifecycle?.key !== intent.key || current.sync) return 'stale';
        await tx.setSync(id, {
          id: intent.remoteId,
          etag: result.etag,
          base: prepared.intent.value,
        });
        await tx.setPending(
          id,
          current.deleted ? 'delete' : current.revision === intent.revision ? null : 'update',
        );
        await tx.setLifecycle(id, null);
        await tx.setGoogleBinding({
          calendarId: provider.calendarId,
          remoteId: intent.remoteId,
          localId: id,
          revision: current.revision,
          deleted: current.deleted,
        });
        return 'sent';
      });
    }
    if (prepared.kind === 'update') {
      const value = validateEventInput(JSON.parse(prepared.intent.value));
      const result = await provider.patch(intent.remoteId, prepared.intent.etag, value);
      if (result.kind !== 'event') return 'uncertain';
      return store.runExclusive(async (tx) => {
        const current = await tx.inspect(id);
        const binding = await tx.getGoogleBinding(provider.calendarId, intent.remoteId);
        if (binding?.missing) return 'uncertain';
        if (
          !current ||
          current.outbox?.key !== intent.key ||
          current.sync?.id !== intent.remoteId ||
          current.sync.etag !== prepared.intent.etag ||
          current.sync.base !== prepared.intent.base ||
          !binding ||
          binding.localId !== id
        )
          return 'stale';
        await tx.setSync(id, {
          id: intent.remoteId,
          etag: result.etag,
          base: prepared.intent.value,
        });
        await tx.setPending(
          id,
          current.deleted ? 'delete' : current.revision === intent.revision ? null : 'update',
        );
        await tx.setOutbox(id, null);
        await tx.setGoogleBinding({
          ...binding,
          revision: intent.revision,
          deleted: false,
        });
        return 'sent';
      });
    }
    if (prepared.fresh) {
      await provider.delete(intent.remoteId, prepared.intent.etag);
    } else {
      try {
        const observed = await provider.get(intent.remoteId);
        if (observed.kind !== 'cancelled') return 'uncertain';
      } catch (error) {
        if (!(
          error instanceof GoogleCalendarError &&
          (error.kind === 'not_found' || error.kind === 'gone')
        ))
          throw error;
      }
    }
    return store.runExclusive(async (tx) => {
      const current = await tx.inspect(id);
      const binding = await tx.getGoogleBinding(provider.calendarId, intent.remoteId);
      if (binding?.missing) return 'uncertain';
      if (
        !current ||
        !current.deleted ||
        current.revision !== intent.revision ||
        current.lifecycle?.key !== intent.key ||
        current.sync?.id !== intent.remoteId ||
        current.sync.etag !== prepared.intent.etag ||
        current.sync.base !== prepared.intent.base ||
        !binding ||
        binding.localId !== id
      )
        return 'stale';
      await tx.setRemoteDeleted(id, true);
      await tx.setPending(id, null);
      await tx.setLifecycle(id, null);
      await tx.setGoogleBinding({ ...binding, revision: current.revision, deleted: true });
      return 'sent';
    });
  } catch (error) {
    if (error instanceof GoogleCalendarError && error.kind === 'conflict') return 'conflict';
    if (
      !prepared.fresh &&
      error instanceof GoogleCalendarError &&
      (error.kind === 'not_found' || error.kind === 'gone')
    )
      return 'uncertain';
    throw error;
  }
}
