import { createHash } from 'node:crypto';
import { stableRemoteId, type Snapshot } from '../../core/calendarSync/model.js';
import { validateEventInput, type ScheduleEventInput } from '../../core/schedule/event.js';
import { GoogleCalendarError, type GoogleCalendarHttp } from './googleCalendarHttp.js';
import type { UnifiedScheduleStore } from './unifiedScheduleStore.js';

function base(event: ScheduleEventInput): string {
  const value: Snapshot = {
    title: event.title,
    date: event.date,
    ...(event.endDate === undefined ? {} : { endDate: event.endDate }),
    ...(event.time === undefined ? {} : { time: event.time }),
    ...(event.endTime === undefined ? {} : { endTime: event.endTime }),
    ...(event.location === undefined ? {} : { location: event.location }),
    notes: event.notes,
  };
  return JSON.stringify(value);
}

function ownership(localId: string, remoteId: string, owner: string | undefined): boolean {
  if (owner !== undefined && owner !== localId) return false;
  return stableRemoteId(localId) !== remoteId || owner === localId;
}

/** Re-observation cannot prove that an uncertain write was ours; it creates a conflict instead. */
export async function reconcileGoogleEvent(
  store: UnifiedScheduleStore,
  provider: GoogleCalendarHttp,
  id: string,
): Promise<
  { kind: 'conflict'; conflictId: string } | { kind: 'uncertain' | 'stale' | 'unsupported' }
> {
  const entry = await store.inspect(id);
  if (!entry || !entry.sync) return { kind: 'unsupported' };
  const binding = (await store.listGoogleBindings(provider.calendarId)).find(
    (value) => value.remoteId === entry.sync?.id && value.localId === id,
  );
  const operation = entry.outbox
    ? 'update'
    : entry.lifecycle?.kind === 'delete'
      ? 'delete'
      : binding?.missing && !entry.lifecycle
        ? 'reappearance'
        : null;
  const intent =
    operation === 'update' ? entry.outbox : operation === 'delete' ? entry.lifecycle : null;
  if (
    !operation ||
    (operation !== 'reappearance' &&
      (!intent ||
        intent.transport !== 'google' ||
        !intent.attempted ||
        intent.calendarId !== provider.calendarId ||
        intent.remoteId !== entry.sync.id)) ||
    (entry.outbox && entry.lifecycle)
  )
    return { kind: 'unsupported' };
  let remote;
  try {
    remote = await provider.get(entry.sync.id);
  } catch (error) {
    if (
      error instanceof GoogleCalendarError &&
      (error.kind === 'not_found' || error.kind === 'gone')
    )
      return { kind: 'uncertain' };
    throw error;
  }
  if (remote.kind !== 'event') return { kind: 'uncertain' };
  if (!ownership(id, remote.id, remote.owner)) return { kind: 'uncertain' };
  const sync = entry.sync;
  const conflictId = createHash('sha256')
    .update(
      JSON.stringify([
        provider.calendarId,
        id,
        intent?.key ?? null,
        entry.revision,
        sync.etag,
        sync.base,
        remote.etag,
        base(remote.event),
      ]),
    )
    .digest('hex');
  const result = await store.runExclusive(async (tx) => {
    const current = await tx.inspect(id);
    if (
      !current ||
      current.revision !== entry.revision ||
      JSON.stringify(await tx.getGoogleBinding(provider.calendarId, sync.id)) !==
        JSON.stringify(binding)
    )
      return 'stale' as const;
    const local = await tx.read(id);
    const value = validateEventInput({ ...remote.event, completed: local?.completed ?? [] });
    return tx.recordGoogleConflict(
      conflictId,
      id,
      { id, ...value },
      {
        calendarId: provider.calendarId,
        remoteId: remote.id,
        etag: remote.etag,
        base: base(remote.event),
        previousEtag: sync.etag,
        previousBase: sync.base,
        operation,
        ...(intent ? { intentKey: intent.key } : {}),
      },
    );
  });
  return result === 'recorded' ? { kind: 'conflict', conflictId } : { kind: 'stale' };
}

export async function resolveGoogleEvent(
  store: UnifiedScheduleStore,
  provider: GoogleCalendarHttp,
  conflictId: string,
  choice: 'local' | 'remote',
): Promise<'resolved' | 'stale' | 'uncertain' | 'unsupported'> {
  const conflict = await store.readConflict(conflictId);
  if (!conflict?.google || conflict.google.calendarId !== provider.calendarId) return 'unsupported';
  if (conflict.resolution !== null) return conflict.resolution === choice ? 'resolved' : 'stale';
  const google = conflict.google;
  const binding = (await store.listGoogleBindings(google.calendarId)).find(
    (value) => value.remoteId === google.remoteId && value.localId === conflict.id,
  );
  if (!binding) return 'stale';
  if (google.operation === 'inbound-delete') {
    const isDeleted = async () => {
      try {
        return (await provider.get(google.remoteId)).kind === 'cancelled';
      } catch (error) {
        if (
          error instanceof GoogleCalendarError &&
          (error.kind === 'not_found' || error.kind === 'gone')
        )
          return true;
        throw error;
      }
    };
    if (!(await isDeleted()) || !(await isDeleted())) return 'stale';
    return store.runExclusive((tx) =>
      tx.resolveGoogleConflict(conflictId, choice, google, binding),
    );
  }
  let remote;
  try {
    remote = await provider.get(google.remoteId);
  } catch (error) {
    if (
      error instanceof GoogleCalendarError &&
      (error.kind === 'not_found' || error.kind === 'gone')
    )
      return 'uncertain';
    throw error;
  }
  if (remote.kind !== 'event') return 'uncertain';
  if (
    !ownership(conflict.id, remote.id, remote.owner) ||
    remote.etag !== google.etag ||
    base(remote.event) !== google.base
  )
    return 'stale';
  let rechecked;
  try {
    rechecked = await provider.get(google.remoteId);
  } catch (error) {
    if (
      error instanceof GoogleCalendarError &&
      (error.kind === 'not_found' || error.kind === 'gone')
    )
      return 'uncertain';
    throw error;
  }
  if (rechecked.kind !== 'event') return 'uncertain';
  if (
    !ownership(conflict.id, rechecked.id, rechecked.owner) ||
    rechecked.etag !== google.etag ||
    base(rechecked.event) !== google.base
  )
    return 'stale';
  return store.runExclusive((tx) => tx.resolveGoogleConflict(conflictId, choice, google, binding));
}
