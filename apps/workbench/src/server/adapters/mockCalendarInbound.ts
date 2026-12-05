import { planChange, type Snapshot } from '../../core/calendarSync/model.js';
import { validateEventInput, type ScheduleEventInput } from '../../core/schedule/event.js';
import type { UnifiedScheduleStore } from './unifiedScheduleStore.js';

export type MockInboundEvidence =
  | { kind: 'event'; id: string; version: number; etag: string; event: ScheduleEventInput }
  | { kind: 'deleted'; id: string; version: number };

/** This version is monotonic only in the injected fake, not a Google etag. */
export interface MockInboundSource {
  readonly calendarId: string;
  read(id: string): Promise<MockInboundEvidence | null>;
}

function snapshot(event: ScheduleEventInput): Snapshot {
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

export async function applyMockInbound(
  store: UnifiedScheduleStore,
  source: MockInboundSource,
  evidence: MockInboundEvidence,
  createId: () => string,
): Promise<'created' | 'linked' | 'deleted' | 'unchanged' | 'stale' | 'conflict' | 'unsupported'> {
  if (
    !source.calendarId ||
    !/^[A-Za-z0-9_-]{1,1024}$/u.test(evidence.id) ||
    !Number.isSafeInteger(evidence.version) ||
    evidence.version < 0
  )
    return 'unsupported';
  const bindingBefore = await store.getBinding(source.calendarId, evidence.id);
  const currentRemote = await source.read(evidence.id);
  if (
    !currentRemote ||
    currentRemote.id !== evidence.id ||
    currentRemote.kind !== evidence.kind ||
    currentRemote.version !== evidence.version
  )
    return 'stale';
  let remoteEvent: ScheduleEventInput | null = null;
  if (evidence.kind === 'event') {
    if (currentRemote.kind !== 'event' || !evidence.etag || currentRemote.etag !== evidence.etag)
      return 'stale';
    try {
      remoteEvent = validateEventInput(evidence.event);
      const currentEvent = validateEventInput(currentRemote.event);
      if (
        remoteEvent.repeat ||
        currentEvent.repeat ||
        currentEvent.exceptions.length ||
        currentEvent.completed.length ||
        remoteEvent.exceptions.length ||
        remoteEvent.completed.length ||
        planChange(snapshot(remoteEvent), snapshot(currentEvent), snapshot(remoteEvent)).kind !==
          'unchanged' ||
        JSON.stringify(remoteEvent) !== JSON.stringify(evidence.event)
      )
        return 'unsupported';
    } catch {
      return 'unsupported';
    }
  }
  return store.runExclusive(async (tx) => {
    const binding = await tx.getBinding(source.calendarId, evidence.id);
    if (JSON.stringify(binding) !== JSON.stringify(bindingBefore)) return 'stale';
    if (binding) {
      if (evidence.version < binding.version) return 'stale';
      if (evidence.version === binding.version) {
        if (binding.deleted !== (evidence.kind === 'deleted')) return 'conflict';
        if (evidence.kind === 'event') {
          const entry = await tx.inspect(binding.localId);
          if (entry?.sync?.etag !== evidence.etag) return 'conflict';
        }
        return 'unchanged';
      }
      if (binding.deleted || evidence.kind !== 'deleted') return 'conflict';
      const entry = await tx.inspect(binding.localId);
      if (
        !entry ||
        entry.deleted ||
        entry.revision !== binding.revision ||
        entry.pending !== null ||
        entry.lifecycle ||
        entry.outbox ||
        entry.sync?.id !== evidence.id
      )
        return 'conflict';
      await tx.remove(binding.localId);
      await tx.setRemoteDeleted(binding.localId, true);
      await tx.setPending(binding.localId, null);
      const deleted = await tx.inspect(binding.localId);
      if (!deleted) throw new Error('missing tombstone');
      await tx.setBinding({
        ...binding,
        version: evidence.version,
        revision: deleted.revision,
        deleted: true,
      });
      return 'deleted';
    }
    if (evidence.kind !== 'event' || remoteEvent === null) return 'unsupported';
    const linked = await tx.findLinked(evidence.id);
    if (linked.length > 1) return 'conflict';
    if (linked.length === 1) {
      const id = linked[0];
      if (!id || (await tx.findLocalBinding(id))) return 'conflict';
      const entry = await tx.inspect(id);
      const local = await tx.read(id);
      if (
        !entry ||
        !local ||
        local.repeat ||
        local.exceptions.length ||
        local.completed.length ||
        entry.deleted ||
        entry.pending !== null ||
        entry.lifecycle ||
        entry.outbox ||
        entry.sync?.etag !== evidence.etag
      )
        return 'conflict';
      let base: Snapshot;
      try {
        base = JSON.parse(entry.sync.base) as Snapshot;
      } catch {
        return 'conflict';
      }
      if (
        planChange(base, snapshot(local), snapshot(remoteEvent)).kind !== 'unchanged' ||
        planChange(base, snapshot(local), base).kind !== 'unchanged'
      )
        return 'conflict';
      await tx.setBinding({
        calendarId: source.calendarId,
        remoteId: evidence.id,
        localId: id,
        version: evidence.version,
        revision: entry.revision,
        deleted: false,
      });
      return 'linked';
    }
    const id = createId();
    if (await tx.inspect(id)) return 'conflict';
    await tx.write({ id, ...remoteEvent });
    await tx.setSync(id, {
      id: evidence.id,
      etag: evidence.etag,
      base: JSON.stringify(snapshot(remoteEvent)),
    });
    const created = await tx.inspect(id);
    if (!created) throw new Error('missing imported schedule');
    await tx.setBinding({
      calendarId: source.calendarId,
      remoteId: evidence.id,
      localId: id,
      version: evidence.version,
      revision: created.revision,
      deleted: false,
    });
    return 'created';
  });
}
