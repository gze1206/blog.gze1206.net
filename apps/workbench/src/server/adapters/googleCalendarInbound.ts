import { createHash } from 'node:crypto';
import { stableRemoteId } from '../../core/calendarSync/model.js';
import { CursorExpiredError } from '../../core/calendarSync/remote.js';
import { validateEventInput, type ScheduleEventInput } from '../../core/schedule/event.js';
import {
  GoogleCalendarError,
  type GoogleCalendarHttp,
  type ShapeReason,
} from './googleCalendarHttp.js';
import type { UnifiedScheduleStore } from './unifiedScheduleStore.js';

type Item = Awaited<ReturnType<GoogleCalendarHttp['get']>>;
export type InboundDeferral =
  | `SHAPE_LIST_${ShapeReason}`
  | `SHAPE_GET_${ShapeReason}`
  | 'REMOTE_UNCONFIRMED'
  | 'INVALID_PAGES'
  | 'STORE_CONFLICT';
class Deferred extends Error {
  constructor(readonly reason: InboundDeferral = 'STORE_CONFLICT') {
    super();
  }
}

function base(event: ScheduleEventInput): string {
  return JSON.stringify({
    title: event.title,
    date: event.date,
    ...(event.endDate === undefined ? {} : { endDate: event.endDate }),
    ...(event.time === undefined ? {} : { time: event.time }),
    ...(event.endTime === undefined ? {} : { endTime: event.endTime }),
    ...(event.location === undefined ? {} : { location: event.location }),
    notes: event.notes,
  });
}

/** Isolated test composition; caller must prove calendar ownership before enabling any real connection. */
export async function syncGoogleInbound(
  store: UnifiedScheduleStore,
  provider: GoogleCalendarHttp,
  createId: () => string,
  onDeferred?: (reason: InboundDeferral) => void,
  options?: { recordConcurrent?: boolean; confirmMissingTombstones?: boolean },
): Promise<'synced' | 'deferred'> {
  const calendarId = provider.calendarId;
  const previous = await store.getGoogleCursor(calendarId);
  async function collect(token: string | null) {
    const items = new Map<string, Item>();
    const seen = new Set<string>();
    let page: string | null = null;
    for (;;) {
      const response = await provider.list(token, page);
      for (const item of response.items) {
        const prior = items.get(item.id);
        if (prior && JSON.stringify(prior) !== JSON.stringify(item))
          throw new Deferred('INVALID_PAGES');
        items.set(item.id, item);
        if (items.size > 10000) throw new Deferred('INVALID_PAGES');
      }
      if (response.nextPageToken === undefined) {
        if (!response.nextSyncToken) throw new Deferred('INVALID_PAGES');
        return { items: [...items.values()], cursor: response.nextSyncToken };
      }
      if (seen.has(response.nextPageToken) || seen.size >= 1000)
        throw new Deferred('INVALID_PAGES');
      seen.add(response.nextPageToken);
      page = response.nextPageToken;
    }
  }
  try {
    let result;
    let full = previous === null;
    try {
      result = await collect(previous);
    } catch (error) {
      if (!(error instanceof CursorExpiredError) || previous === null) throw error;
      full = true;
      result = await collect(null);
    }
    const bindingsBefore = await store.listGoogleBindings(calendarId);
    const missing = new Set<string>();
    const verified: Item[] = [];
    for (const item of result.items) {
      if (item.kind === 'unsupported') throw new Deferred(`SHAPE_LIST_${item.reason}`);
      let latest: Item;
      try {
        latest = await provider.get(item.id);
      } catch (error) {
        if (
          error instanceof GoogleCalendarError &&
          (error.kind === 'not_found' || error.kind === 'gone')
        ) {
          if (options?.confirmMissingTombstones && item.kind === 'cancelled') {
            verified.push(item);
            continue;
          }
          throw new Deferred('REMOTE_UNCONFIRMED');
        }
        throw error;
      }
      if (latest.kind === 'unsupported') throw new Deferred(`SHAPE_GET_${latest.reason}`);
      if (JSON.stringify(item) !== JSON.stringify(latest)) throw new Deferred('REMOTE_UNCONFIRMED');
      verified.push(latest);
    }
    if (bindingsBefore) {
      const included = new Set(verified.map((item) => item.id));
      for (const binding of bindingsBefore) {
        if (binding.deleted || included.has(binding.remoteId) || (!full && !binding.missing))
          continue;
        try {
          const latest = await provider.get(binding.remoteId);
          if (latest.kind === 'unsupported') throw new Deferred(`SHAPE_GET_${latest.reason}`);
          verified.push(latest);
        } catch (error) {
          if (
            error instanceof GoogleCalendarError &&
            (error.kind === 'not_found' || error.kind === 'gone')
          ) {
            missing.add(binding.remoteId);
            continue;
          }
          throw error;
        }
      }
    }
    await store.runExclusive(async (tx) => {
      if ((await tx.getGoogleCursor(calendarId)) !== previous) throw new Deferred();
      if (
        bindingsBefore &&
        JSON.stringify(await tx.listGoogleBindings(calendarId)) !== JSON.stringify(bindingsBefore)
      )
        throw new Deferred();
      for (const binding of bindingsBefore) {
        if (missing.has(binding.remoteId)) await tx.setGoogleBinding({ ...binding, missing: true });
      }
      for (const item of verified) {
        const binding = await tx.getGoogleBinding(calendarId, item.id);
        if (binding) {
          const existing = await tx.inspect(binding.localId);
          if (binding.deleted && item.kind === 'cancelled' && existing?.sync?.id !== item.id)
            continue;
          if (binding.missing && existing) {
            const conflict = await tx.hasUnresolvedConflict(binding.localId);
            if (
              existing.revision !== binding.revision ||
              existing.pending !== null ||
              existing.outbox ||
              existing.lifecycle ||
              conflict
            ) {
              if (
                !conflict &&
                !existing.outbox &&
                !existing.lifecycle &&
                item.kind === 'event' &&
                existing.sync?.id === item.id &&
                existing.sync.etag === item.etag &&
                existing.sync.base === base(item.event)
              ) {
                await tx.setGoogleBinding({ ...binding, missing: false });
              }
              continue;
            }
          }
          if (
            options?.recordConcurrent === true &&
            existing &&
            existing.sync?.id === item.id &&
            item.kind === 'cancelled' &&
            !existing.deleted &&
            !binding.deleted &&
            !binding.missing &&
            !existing.outbox &&
            !existing.lifecycle &&
            (existing.revision !== binding.revision || existing.pending === 'update')
          ) {
            const conflictId = createHash('sha256')
              .update(
                JSON.stringify([
                  calendarId,
                  item.id,
                  existing.revision,
                  existing.sync.etag,
                  existing.sync.base,
                  'deleted',
                ]),
              )
              .digest('hex');
            const recorded = await tx.recordGoogleConflict(conflictId, binding.localId, null, {
              calendarId,
              remoteId: item.id,
              etag: existing.sync.etag,
              base: existing.sync.base,
              previousEtag: existing.sync.etag,
              previousBase: existing.sync.base,
              operation: 'inbound-delete',
            });
            if (recorded !== 'recorded') throw new Deferred();
            continue;
          }
          if (
            options?.recordConcurrent === true &&
            existing &&
            existing.sync?.id === item.id &&
            (existing.revision !== binding.revision ||
              existing.pending === 'update' ||
              existing.pending === 'delete') &&
            !binding.deleted &&
            !binding.missing &&
            !existing.outbox &&
            !existing.lifecycle &&
            item.kind === 'event'
          ) {
            const remoteBase = base(item.event);
            if (existing.sync.etag === item.etag) {
              if (existing.sync.base !== remoteBase) throw new Deferred();
              continue;
            }
            const local = await tx.read(binding.localId);
            if (local && (local.repeat || local.exceptions.length)) throw new Deferred();
            if (!local && !existing.deleted) throw new Deferred();
            const next = validateEventInput({ ...item.event, completed: local?.completed ?? [] });
            const conflictId = createHash('sha256')
              .update(
                JSON.stringify([
                  calendarId,
                  item.id,
                  existing.revision,
                  existing.sync.etag,
                  item.etag,
                  remoteBase,
                ]),
              )
              .digest('hex');
            const recorded = await tx.recordGoogleConflict(
              conflictId,
              binding.localId,
              { id: binding.localId, ...next },
              {
                calendarId,
                remoteId: item.id,
                etag: item.etag,
                base: remoteBase,
                previousEtag: existing.sync.etag,
                previousBase: existing.sync.base,
                operation: 'inbound',
              },
            );
            if (recorded !== 'recorded') throw new Deferred();
            continue;
          }
          if (
            !existing ||
            existing.revision !== binding.revision ||
            existing.pending !== null ||
            existing.outbox ||
            existing.lifecycle ||
            existing.sync?.id !== item.id
          )
            throw new Deferred();
          if (binding.missing) await tx.setGoogleBinding({ ...binding, missing: false });
          if (item.kind === 'cancelled') {
            if (binding.deleted && existing.deleted) continue;
            if (binding.deleted || existing.deleted) throw new Deferred();
            await tx.remove(binding.localId);
            await tx.setRemoteDeleted(binding.localId, true);
            const deleted = await tx.inspect(binding.localId);
            if (!deleted) throw new Deferred();
            await tx.setGoogleBinding({
              ...binding,
              missing: false,
              revision: deleted.revision,
              deleted: true,
            });
          } else if (item.kind === 'event') {
            if (binding.deleted || existing.deleted) throw new Deferred();
            if (existing.sync.etag === item.etag) {
              if (existing.sync.base !== base(item.event)) throw new Deferred();
              continue;
            }
            const local = await tx.read(binding.localId);
            if (local && (local.repeat || local.exceptions.length)) throw new Deferred();
            if (!local && !existing.deleted) throw new Deferred();
            const next = validateEventInput({ ...item.event, completed: local?.completed ?? [] });
            await tx.write({ id: binding.localId, ...next });
            await tx.setSync(binding.localId, {
              id: item.id,
              etag: item.etag,
              base: base(item.event),
            });
            const updated = await tx.inspect(binding.localId);
            if (!updated) throw new Deferred();
            await tx.setGoogleBinding({ ...binding, missing: false, revision: updated.revision });
          }
          continue;
        }
        const linked = await tx.findLinked(item.id);
        if (item.kind === 'cancelled') {
          if (linked.length) throw new Deferred();
          continue;
        }
        if (item.kind !== 'event') throw new Deferred();
        let localId: string;
        if (linked.length) {
          if (
            linked.length !== 1 ||
            !item.owner ||
            linked[0] !== item.owner ||
            stableRemoteId(item.owner) !== item.id
          )
            throw new Deferred();
          localId = item.owner;
          const existing = await tx.inspect(localId);
          if (
            !existing ||
            existing.deleted ||
            existing.pending !== null ||
            existing.outbox ||
            existing.lifecycle ||
            existing.sync?.etag !== item.etag ||
            existing.sync.base !== base(item.event)
          )
            throw new Deferred();
        } else {
          localId = createId();
          if (await tx.inspect(localId)) throw new Deferred();
          await tx.write({ id: localId, ...item.event });
          await tx.setSync(localId, { id: item.id, etag: item.etag, base: base(item.event) });
        }
        const entry = await tx.inspect(localId);
        if (!entry) throw new Deferred();
        await tx.setGoogleBinding({
          calendarId,
          remoteId: item.id,
          localId,
          revision: entry.revision,
          deleted: false,
        });
      }
      await tx.setGoogleCursor(calendarId, result.cursor);
    });
    return 'synced';
  } catch (error) {
    if (error instanceof Deferred) {
      onDeferred?.(error.reason);
      return 'deferred';
    }
    throw error;
  }
}
