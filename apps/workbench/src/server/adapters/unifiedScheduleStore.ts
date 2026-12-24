import { lstat, readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import {
  assertScheduleId,
  parseEvent,
  serializeEvent,
  type ScheduleEvent,
} from '../../core/schedule/event.js';
import { atomicWriteFile, createDirectoryDurably, type AtomicWriteStep } from './atomicWrite.js';
import { acquireCalendarSyncLock, acquireScheduleLockWhenAvailable } from './calendarSyncLock.js';
import { resolveWorkspacePath } from './paths.js';

const syncSchema = z
  .object({
    id: z.string().min(1),
    etag: z.string().min(1),
    base: z.string(),
  })
  .strict();
const outboxSchema = z
  .object({
    key: z.string().uuid(),
    revision: z.number().int().nonnegative(),
    remoteId: z.string().min(1),
    etag: z.string().min(1),
    base: z.string(),
    value: z.string(),
    transport: z.literal('google').optional(),
    attempted: z.boolean().optional(),
    calendarId: z.string().min(1).optional(),
  })
  .strict();
const lifecycleSchema = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('create'),
      key: z.string().uuid(),
      revision: z.number().int().nonnegative(),
      remoteId: z.string().min(1),
      value: z.string(),
      transport: z.literal('google').optional(),
      attempted: z.boolean().optional(),
      calendarId: z.string().min(1).optional(),
    })
    .strict(),
  z
    .object({
      kind: z.literal('delete'),
      key: z.string().uuid(),
      revision: z.number().int().nonnegative(),
      remoteId: z.string().min(1),
      etag: z.string().min(1),
      base: z.string(),
      transport: z.literal('google').optional(),
      attempted: z.boolean().optional(),
      calendarId: z.string().min(1).optional(),
    })
    .strict(),
]);
const entrySchema = z
  .object({
    source: z.string().nullable(),
    revision: z.number().int().nonnegative(),
    pending: z.enum(['create', 'update', 'delete']).nullable(),
    deleted: z.boolean(),
    sync: syncSchema.nullable(),
    outbox: outboxSchema.nullable().optional(),
    lifecycle: lifecycleSchema.nullable().optional(),
    remoteDeleted: z.boolean().optional(),
    recreateRemoteId: z
      .string()
      .regex(/^[a-f0-9]{65}$/u)
      .optional(),
  })
  .strict();
const googleConflictSchema = z
  .object({
    calendarId: z.string().min(1),
    remoteId: z.string().min(1),
    etag: z.string().min(1),
    base: z.string(),
    previousEtag: z.string().min(1),
    previousBase: z.string(),
    operation: z.enum(['update', 'delete', 'reappearance', 'inbound', 'inbound-delete']),
    intentKey: z.string().uuid().optional(),
  })
  .strict();
const conflictSchema = z
  .object({
    id: z.string(),
    expectedRevision: z.number().int().nonnegative(),
    observedRevision: z.number().int().nonnegative(),
    localSource: z.string().nullable().optional(),
    remoteSource: z.string().nullable(),
    resolution: z.enum(['local', 'remote', 'applied', 'superseded']).nullable(),
    google: googleConflictSchema.optional(),
  })
  .strict();
const bindingSchema = z
  .object({
    calendarId: z.string().min(1),
    remoteId: z.string().min(1),
    localId: z.string(),
    version: z.number().int().nonnegative(),
    revision: z.number().int().nonnegative(),
    deleted: z.boolean(),
  })
  .strict();
const googleBindingSchema = z
  .object({
    calendarId: z.string().min(1),
    remoteId: z.string().min(1),
    localId: z.string(),
    revision: z.number().int().nonnegative(),
    deleted: z.boolean(),
    missing: z.boolean().optional(),
  })
  .strict();
const stateSchema = z
  .object({
    format: z.literal(2),
    generation: z.number().int().nonnegative(),
    entries: z.record(z.string(), entrySchema),
    conflicts: z.record(z.string(), conflictSchema).default({}),
    bindings: z.record(z.string(), bindingSchema).default({}),
    googleBindings: z.record(z.string(), googleBindingSchema).default({}),
    googleCursors: z.record(z.string(), z.string().min(1)).default({}),
  })
  .strict();
type State = z.infer<typeof stateSchema>;
type Entry = z.infer<typeof entrySchema>;

export interface UnifiedTransaction {
  recordGoogleConflict(
    conflictId: string,
    id: string,
    event: ScheduleEvent | null,
    evidence: z.infer<typeof googleConflictSchema>,
  ): Promise<'recorded' | 'stale'>;
  resolveGoogleConflict(
    conflictId: string,
    choice: 'local' | 'remote',
    evidence: z.infer<typeof googleConflictSchema>,
    expectedBinding: z.infer<typeof googleBindingSchema>,
  ): Promise<'resolved' | 'stale'>;
  hasUnresolvedConflict(id: string): Promise<boolean>;
  getGoogleCursor(calendarId: string): Promise<string | null>;
  setGoogleCursor(calendarId: string, cursor: string): Promise<void>;
  getGoogleBinding(
    calendarId: string,
    remoteId: string,
  ): Promise<z.infer<typeof googleBindingSchema> | null>;
  listGoogleBindings(calendarId: string): Promise<z.infer<typeof googleBindingSchema>[]>;
  setGoogleBinding(binding: z.infer<typeof googleBindingSchema>): Promise<void>;
  getBinding(calendarId: string, remoteId: string): Promise<z.infer<typeof bindingSchema> | null>;
  setBinding(binding: z.infer<typeof bindingSchema>): Promise<void>;
  findLinked(remoteId: string): Promise<string[]>;
  findLocalBinding(localId: string): Promise<z.infer<typeof bindingSchema> | null>;
  inspect(id: string): Promise<Entry | null>;
  read(id: string): Promise<ScheduleEvent | null>;
  write(event: ScheduleEvent): Promise<void>;
  remove(id: string): Promise<void>;
  setPending(id: string, pending: Entry['pending']): Promise<void>;
  setSync(id: string, sync: Entry['sync']): Promise<void>;
  setOutbox(id: string, outbox: z.infer<typeof outboxSchema> | null): Promise<void>;
  setLifecycle(id: string, lifecycle: z.infer<typeof lifecycleSchema> | null): Promise<void>;
  setRemoteDeleted(id: string, deleted: boolean): Promise<void>;
  applyRemoteIfRevision(
    id: string,
    expectedRevision: number,
    event: ScheduleEvent | null,
  ): Promise<boolean>;
  applyRemoteOrRecord(
    conflictId: string,
    id: string,
    expectedRevision: number,
    event: ScheduleEvent | null,
  ): Promise<'applied' | 'conflict'>;
  resolveConflict(conflictId: string, choice: 'local' | 'remote'): Promise<'resolved' | 'stale'>;
}

/** Isolated prototype: callers must fence legacy writers and must not use this in production yet. */
export class UnifiedScheduleStore {
  constructor(
    private readonly root: string,
    private readonly onWriteStep?: (step: AtomicWriteStep) => void,
    private readonly allowRestoreReconciliation = false,
    private readonly lockUnresolvedConflicts = false,
  ) {}

  private async paths() {
    const directory = await resolveWorkspacePath(this.root, 'schedule');
    await createDirectoryDurably(directory);
    const privateDirectory = await resolveWorkspacePath(this.root, '.workbench');
    await createDirectoryDurably(privateDirectory);
    await rejectSymlink(path.join(directory, 'state-v2.json'));
    await rejectSymlink(path.join(privateDirectory, 'schedule-sync.lock.db'));
    return {
      directory,
      state: await resolveWorkspacePath(this.root, 'schedule/state-v2.json'),
      lock: await resolveWorkspacePath(this.root, '.workbench/schedule-sync.lock.db'),
    };
  }

  private async load(filename: string): Promise<State> {
    return this.parseState(await readFile(filename));
  }

  private parseState(bytes: Uint8Array): State {
    const source = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
    const state = stateSchema.parse(JSON.parse(source));
    for (const [id, entry] of Object.entries(state.entries)) {
      assertScheduleId(id);
      if (entry.deleted !== (entry.source === null)) throw new Error('invalid tombstone');
      if (entry.source !== null) parseEvent(id, entry.source);
    }
    for (const [conflictId, conflict] of Object.entries(state.conflicts)) {
      assertConflictId(conflictId);
      assertScheduleId(conflict.id);
      if (!Object.hasOwn(state.entries, conflict.id)) throw new Error('orphan conflict');
      if (conflict.localSource != null) parseEvent(conflict.id, conflict.localSource);
      if (conflict.remoteSource !== null) parseEvent(conflict.id, conflict.remoteSource);
    }
    for (const [key, binding] of Object.entries(state.bindings)) {
      assertScheduleId(binding.localId);
      if (
        key !== JSON.stringify([binding.calendarId, binding.remoteId]) ||
        !Object.hasOwn(state.entries, binding.localId)
      )
        throw new Error('invalid remote binding');
    }
    for (const [key, binding] of Object.entries(state.googleBindings)) {
      assertScheduleId(binding.localId);
      if (
        key !== JSON.stringify([binding.calendarId, binding.remoteId]) ||
        !Object.hasOwn(state.entries, binding.localId)
      )
        throw new Error('invalid Google binding');
    }
    return state;
  }

  async migrate(): Promise<number> {
    return this.withMigrationLock((migrate) => migrate());
  }

  /** Hold the schedule lock for a complete offline transition. */
  async withMigrationLock<T>(task: (migrate: () => Promise<number>) => Promise<T>): Promise<T> {
    const paths = await this.paths();
    const release = await acquireScheduleLockWhenAvailable(paths.lock);
    let active = true;
    let called = false;
    let inProgress: Promise<number> | undefined;
    const migrate = (): Promise<number> => {
      if (!active || called) return Promise.reject(new Error('migration guard rejected'));
      called = true;
      inProgress = (async () => {
        try {
          return Object.keys((await this.load(paths.state)).entries).length;
        } catch (error) {
          if (!isMissing(error)) throw error;
        }
        const entries: Record<string, Entry> = {};
        for (const name of (await readdir(paths.directory))
          .filter((value) => value.endsWith('.md'))
          .sort()) {
          const id = name.slice(0, -3);
          assertScheduleId(id);
          const filename = await resolveWorkspacePath(this.root, `schedule/${name}`);
          if (!(await lstat(path.join(paths.directory, name))).isFile())
            throw new Error('legacy schedule must be a regular file');
          const source = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(
            await readFile(filename),
          );
          parseEvent(id, source);
          entries[id] = { source, revision: 0, pending: null, deleted: false, sync: null };
        }
        await atomicWriteFile(
          paths.state,
          JSON.stringify({ format: 2, generation: 0, entries }),
          this.onWriteStep,
        );
        return Object.keys(entries).length;
      })();
      return inProgress;
    };
    try {
      return await task(migrate);
    } finally {
      active = false;
      try {
        await inProgress;
      } finally {
        release();
      }
    }
  }

  /** Test-only local backup; restoring a previous state never contacts a provider. */
  async exportBackup(): Promise<Uint8Array> {
    const paths = await this.paths();
    const release = acquireCalendarSyncLock(paths.lock);
    try {
      const bytes = await readFile(paths.state);
      this.parseState(bytes);
      return bytes;
    } finally {
      release();
    }
  }

  /** Refuse to overwrite any existing state; callers must stop legacy and external writers. */
  async restoreBackup(bytes: Uint8Array): Promise<void> {
    const snapshot = Uint8Array.from(bytes);
    const paths = await this.paths();
    const release = await acquireScheduleLockWhenAvailable(paths.lock);
    try {
      this.parseState(snapshot);
      try {
        await lstat(paths.state);
        throw new Error('schedule state already exists');
      } catch (error) {
        if (!isMissing(error)) throw error;
      }
      await atomicWriteFile(paths.state, snapshot, this.onWriteStep);
    } finally {
      release();
    }
  }

  async inspect(id: string): Promise<Entry | null> {
    assertScheduleId(id);
    const paths = await this.paths();
    return (await this.load(paths.state)).entries[id] ?? null;
  }

  async getBinding(calendarId: string, remoteId: string) {
    const paths = await this.paths();
    return (await this.load(paths.state)).bindings[JSON.stringify([calendarId, remoteId])] ?? null;
  }

  async getGoogleCursor(calendarId: string): Promise<string | null> {
    const paths = await this.paths();
    return (await this.load(paths.state)).googleCursors[JSON.stringify(calendarId)] ?? null;
  }

  async listGoogleBindings(calendarId: string) {
    const paths = await this.paths();
    return Object.values((await this.load(paths.state)).googleBindings)
      .filter((value) => value.calendarId === calendarId)
      .sort((left, right) => left.remoteId.localeCompare(right.remoteId));
  }

  async listGoogleConflictIds(calendarId: string): Promise<string[]> {
    const paths = await this.paths();
    const state = await this.load(paths.state);
    return Object.entries(state.conflicts)
      .filter(
        ([, conflict]) =>
          conflict.resolution === null && conflict.google?.calendarId === calendarId,
      )
      .map(([id]) => id)
      .sort();
  }
  async readConflict(conflictId: string) {
    assertConflictId(conflictId);
    const paths = await this.paths();
    const conflicts = (await this.load(paths.state)).conflicts;
    if (!Object.hasOwn(conflicts, conflictId)) return null;
    const conflict = conflicts[conflictId];
    if (!conflict) throw new Error('invalid conflict');
    if (conflict.resolution === 'applied') return null;
    return {
      id: conflict.id,
      expectedRevision: conflict.expectedRevision,
      observedRevision: conflict.observedRevision,
      local:
        conflict.localSource === undefined
          ? undefined
          : conflict.localSource === null
            ? null
            : parseEvent(conflict.id, conflict.localSource),
      remote:
        conflict.remoteSource === null ? null : parseEvent(conflict.id, conflict.remoteSource),
      resolution: conflict.resolution,
      google: conflict.google,
    };
  }

  async read(id: string): Promise<ScheduleEvent | null> {
    const entry = await this.inspect(id);
    return entry?.source == null ? null : parseEvent(id, entry.source);
  }

  async list() {
    const paths = await this.paths();
    const state = await this.load(paths.state);
    return {
      events: Object.entries(state.entries).flatMap(([id, entry]) =>
        entry.source === null ? [] : [parseEvent(id, entry.source)],
      ),
      problems: [],
    };
  }

  /** Pending operations are recovered before importing remote changes. */
  async listGooglePendingIds(): Promise<string[]> {
    const paths = await this.paths();
    const state = await this.load(paths.state);
    return Object.entries(state.entries)
      .filter(([, entry]) => entry.lifecycle != null || entry.outbox != null)
      .map(([id]) => id)
      .sort();
  }
  /** Includes durable linked tombstones and uncertain outbound operations. */
  async listGoogleCandidates(): Promise<string[]> {
    const paths = await this.paths();
    const state = await this.load(paths.state);
    return Object.entries(state.entries)
      .filter(
        ([, entry]) =>
          !entry.remoteDeleted &&
          (!entry.deleted ||
            entry.sync !== null ||
            entry.lifecycle != null ||
            entry.outbox != null),
      )
      .map(([id]) => id)
      .sort();
  }
  /** Refuse automatic post-restore sync if the backup contains unproven local writes. */
  async isGoogleRestoreClean(calendarId: string): Promise<boolean> {
    const paths = await this.paths();
    const state = await this.load(paths.state);
    if (Object.values(state.conflicts).some((conflict) => conflict.resolution === null))
      return false;
    if (
      Object.values(state.googleBindings).some(
        (binding) => binding.calendarId !== calendarId || binding.missing,
      )
    )
      return false;
    for (const [id, entry] of Object.entries(state.entries)) {
      if (entry.pending || entry.outbox || entry.lifecycle) return false;
      if (!entry.sync) {
        if (!entry.deleted) return false;
        continue;
      }
      const binding = state.googleBindings[JSON.stringify([calendarId, entry.sync.id])];
      if (
        !binding ||
        binding.localId !== id ||
        binding.revision !== entry.revision ||
        binding.deleted !== entry.deleted
      )
        return false;
      if (entry.deleted !== (entry.remoteDeleted === true)) return false;
    }
    return true;
  }
  async exportMarkdown(): Promise<Record<string, string>> {
    const paths = await this.paths();
    const state = await this.load(paths.state);
    return Object.fromEntries(
      Object.entries(state.entries).flatMap(([id, entry]) =>
        entry.source === null ? [] : [[id, entry.source]],
      ),
    );
  }

  async runExclusive<T>(task: (transaction: UnifiedTransaction) => Promise<T>): Promise<T> {
    const paths = await this.paths();
    const release = acquireCalendarSyncLock(paths.lock);
    try {
      if (!this.allowRestoreReconciliation) {
        const marker = await resolveWorkspacePath(this.root, '.workbench/schedule-restored.json');
        try {
          await lstat(marker);
          throw new Error('schedule reconciliation required');
        } catch (error) {
          if (!isMissing(error)) throw error;
        }
      }
      const state = await this.load(paths.state);
      function resolveStoredConflict(
        conflictId: string,
        choice: 'local' | 'remote',
      ): 'resolved' | 'stale' {
        assertConflictId(conflictId);
        if (choice !== 'local' && choice !== 'remote') throw new Error('invalid choice');
        const conflict = Object.hasOwn(state.conflicts, conflictId)
          ? state.conflicts[conflictId]
          : undefined;
        if (!conflict) throw new Error('conflict not found');
        if (conflict.resolution === 'applied') throw new Error('not a conflict');
        if (conflict.resolution !== null) {
          if (conflict.resolution !== choice) throw new Error('conflict already resolved');
          return 'resolved';
        }
        const previous = state.entries[conflict.id];
        if (!previous || previous.revision !== conflict.observedRevision) return 'stale';
        state.entries[conflict.id] = {
          ...previous,
          revision: previous.revision + 1,
          ...(choice === 'remote'
            ? { source: conflict.remoteSource, deleted: conflict.remoteSource === null }
            : {}),
        };
        state.conflicts[conflictId] = { ...conflict, resolution: choice };
        return 'resolved';
      }
      const transaction: UnifiedTransaction = {
        resolveGoogleConflict: async (conflictId, choice, evidence, expectedBinding) => {
          assertConflictId(conflictId);
          const google = googleConflictSchema.parse(evidence);
          const conflict = Object.hasOwn(state.conflicts, conflictId)
            ? state.conflicts[conflictId]
            : undefined;
          if (!conflict?.google || JSON.stringify(conflict.google) !== JSON.stringify(google))
            return 'stale';
          if (conflict.resolution !== null)
            return conflict.resolution === choice ? 'resolved' : 'stale';
          const current = state.entries[conflict.id];
          const bindingKey = JSON.stringify([google.calendarId, google.remoteId]);
          const binding = state.googleBindings[bindingKey];
          const intent =
            google.operation === 'update'
              ? current?.outbox
              : google.operation === 'delete'
                ? current?.lifecycle
                : null;
          if (
            !current ||
            current.revision !== conflict.observedRevision ||
            current.sync?.id !== google.remoteId ||
            current.sync.etag !== google.previousEtag ||
            current.sync.base !== google.previousBase ||
            !binding ||
            binding.localId !== conflict.id ||
            JSON.stringify(binding) !== JSON.stringify(expectedBinding) ||
            (google.operation === 'reappearance'
              ? !binding.missing || !!current.outbox || !!current.lifecycle
              : google.operation === 'inbound' || google.operation === 'inbound-delete'
                ? !!binding.missing || binding.deleted || !!current.outbox || !!current.lifecycle
                : !intent ||
                  intent.key !== (google.intentKey ?? conflictId) ||
                  intent.transport !== 'google' ||
                  intent.calendarId !== google.calendarId ||
                  !('etag' in intent) ||
                  intent.etag !== google.previousEtag ||
                  intent.base !== google.previousBase ||
                  (google.operation === 'delete' && current.lifecycle?.kind !== 'delete'))
          )
            return 'stale';
          if (google.operation === 'inbound-delete') {
            if (choice === 'local' && current.deleted) return 'stale';
            if (resolveStoredConflict(conflictId, choice) !== 'resolved') return 'stale';
            const resolved = state.entries[conflict.id];
            if (!resolved) throw new Error('missing resolved event');
            if (choice === 'local') {
              state.entries[conflict.id] = {
                ...resolved,
                sync: null,
                remoteDeleted: false,
                pending: 'create',
                recreateRemoteId: `a${conflictId}`,
              };
              state.googleBindings[bindingKey] = {
                ...binding,
                missing: false,
                revision: resolved.revision,
                deleted: true,
              };
            } else {
              state.entries[conflict.id] = { ...resolved, remoteDeleted: true, pending: null };
              state.googleBindings[bindingKey] = {
                ...binding,
                missing: false,
                revision: resolved.revision,
                deleted: true,
              };
            }
            return 'resolved';
          }
          if (resolveStoredConflict(conflictId, choice) !== 'resolved') return 'stale';
          const resolved = state.entries[conflict.id];
          if (!resolved) throw new Error('missing resolved event');
          state.entries[conflict.id] = {
            ...resolved,
            sync: { id: google.remoteId, etag: google.etag, base: google.base },
            remoteDeleted: false,
            pending: choice === 'remote' ? null : resolved.deleted ? 'delete' : 'update',
            ...(google.operation === 'update'
              ? { outbox: null }
              : google.operation === 'delete'
                ? { lifecycle: null }
                : {}),
          };
          state.googleBindings[bindingKey] = {
            ...binding,
            missing: false,
            revision: resolved.revision,
            deleted: false,
          };
          return 'resolved';
        },
        recordGoogleConflict: async (conflictId, id, event, evidence) => {
          assertConflictId(conflictId);
          assertScheduleId(id);
          const google = googleConflictSchema.parse(evidence);
          if (
            (event === null) !== (google.operation === 'inbound-delete') ||
            (event && event.id !== id)
          )
            throw new Error('schedule id mismatch');
          const entry = state.entries[id];
          if (
            !entry ||
            entry.sync?.id !== google.remoteId ||
            entry.sync.etag !== google.previousEtag ||
            entry.sync.base !== google.previousBase
          )
            return 'stale';
          const intent =
            google.operation === 'update'
              ? entry.outbox
              : google.operation === 'delete'
                ? entry.lifecycle
                : null;
          if (google.operation === 'delete' && entry.lifecycle?.kind !== 'delete') return 'stale';
          if (
            google.operation !== 'reappearance' &&
            google.operation !== 'inbound' &&
            google.operation !== 'inbound-delete' &&
            (!intent ||
              intent.key !== (google.intentKey ?? conflictId) ||
              intent.transport !== 'google' ||
              intent.calendarId !== google.calendarId ||
              !('etag' in intent) ||
              intent.etag !== google.previousEtag ||
              intent.base !== google.previousBase)
          )
            return 'stale';
          const binding =
            state.googleBindings[JSON.stringify([google.calendarId, google.remoteId])];
          if (!binding || binding.localId !== id) return 'stale';
          if (
            (google.operation === 'inbound' || google.operation === 'inbound-delete') &&
            (binding.missing ||
              binding.deleted ||
              entry.outbox ||
              entry.lifecycle ||
              (entry.revision === binding.revision && entry.pending !== 'update'))
          )
            return 'stale';
          if (
            google.operation === 'reappearance' &&
            (!binding.missing || entry.outbox || entry.lifecycle)
          )
            return 'stale';
          const remoteSource = event === null ? null : serializeEvent(event);
          if (remoteSource !== null) parseEvent(id, remoteSource);
          const existing = Object.hasOwn(state.conflicts, conflictId)
            ? state.conflicts[conflictId]
            : undefined;
          if (existing) {
            if (
              existing.id !== id ||
              existing.remoteSource !== remoteSource ||
              JSON.stringify(existing.google) !== JSON.stringify(google) ||
              existing.observedRevision !== entry.revision ||
              existing.resolution !== null
            )
              return 'stale';
            return 'recorded';
          }
          for (const [oldId, old] of Object.entries(state.conflicts)) {
            if (
              oldId !== conflictId &&
              old.id === id &&
              old.resolution === null &&
              old.google?.calendarId === google.calendarId &&
              old.google.remoteId === google.remoteId
            ) {
              state.conflicts[oldId] = { ...old, resolution: 'superseded' };
            }
          }
          state.conflicts[conflictId] = {
            id,
            expectedRevision: intent?.revision ?? binding.revision,
            observedRevision: entry.revision,
            localSource: entry.source,
            remoteSource,
            resolution: null,
            google,
          };
          return 'recorded';
        },
        hasUnresolvedConflict: async (id) =>
          Object.values(state.conflicts).some(
            (conflict) => conflict.id === id && conflict.resolution === null,
          ),
        getGoogleCursor: async (calendarId) =>
          state.googleCursors[JSON.stringify(calendarId)] ?? null,
        setGoogleCursor: async (calendarId, cursor) => {
          if (!calendarId || !cursor) throw new Error('invalid calendar cursor');
          state.googleCursors[JSON.stringify(calendarId)] = cursor;
        },
        getGoogleBinding: async (calendarId, remoteId) =>
          state.googleBindings[JSON.stringify([calendarId, remoteId])] ?? null,
        listGoogleBindings: async (calendarId) =>
          Object.values(state.googleBindings)
            .filter((value) => value.calendarId === calendarId)
            .sort((left, right) => left.remoteId.localeCompare(right.remoteId)),
        setGoogleBinding: async (binding) => {
          const valid = googleBindingSchema.parse(binding);
          assertScheduleId(valid.localId);
          if (!Object.hasOwn(state.entries, valid.localId))
            throw new Error('missing bound schedule');
          const key = JSON.stringify([valid.calendarId, valid.remoteId]);
          const existing = state.googleBindings[key];
          if (existing && existing.localId !== valid.localId)
            throw new Error('Google binding already exists');
          if (
            Object.entries(state.googleBindings).some(
              ([other, value]) =>
                other !== key && value.localId === valid.localId && !value.deleted,
            )
          )
            throw new Error('schedule already bound');
          state.googleBindings[key] = valid;
        },
        getBinding: async (calendarId, remoteId) =>
          state.bindings[JSON.stringify([calendarId, remoteId])] ?? null,
        findLinked: async (remoteId) =>
          Object.entries(state.entries).flatMap(([id, entry]) =>
            entry.sync?.id === remoteId ? [id] : [],
          ),
        findLocalBinding: async (localId) =>
          Object.values(state.bindings).find((value) => value.localId === localId) ?? null,
        setBinding: async (binding) => {
          const valid = bindingSchema.parse(binding);
          assertScheduleId(valid.localId);
          if (!Object.hasOwn(state.entries, valid.localId))
            throw new Error('missing bound schedule');
          const key = JSON.stringify([valid.calendarId, valid.remoteId]);
          const existing = state.bindings[key];
          if (existing && existing.localId !== valid.localId)
            throw new Error('binding already exists');
          if (
            Object.entries(state.bindings).some(
              ([other, value]) => other !== key && value.localId === valid.localId,
            )
          )
            throw new Error('schedule already bound');
          state.bindings[key] = valid;
        },
        inspect: async (id) => {
          assertScheduleId(id);
          const entry = state.entries[id];
          return entry ? structuredClone(entry) : null;
        },
        read: async (id) => {
          assertScheduleId(id);
          const source = state.entries[id]?.source;
          return source == null ? null : parseEvent(id, source);
        },
        write: async (event) => {
          if (
            this.lockUnresolvedConflicts &&
            Object.values(state.conflicts).some(
              (conflict) => conflict.id === event.id && conflict.resolution === null,
            )
          )
            throw new Error('resolve schedule conflict first');
          const source = serializeEvent(event);
          parseEvent(event.id, source);
          const previous = state.entries[event.id];
          if (previous?.deleted) throw new Error('deleted schedule id cannot be reused');
          state.entries[event.id] = {
            source,
            revision: (previous?.revision ?? 0) + 1,
            pending: previous?.pending ?? null,
            deleted: false,
            sync: previous?.sync ?? null,
            outbox: previous?.outbox ?? null,
            lifecycle: previous?.lifecycle ?? null,
            remoteDeleted: previous?.remoteDeleted ?? false,
            ...(previous?.recreateRemoteId ? { recreateRemoteId: previous.recreateRemoteId } : {}),
          };
        },
        remove: async (id) => {
          assertScheduleId(id);
          if (
            this.lockUnresolvedConflicts &&
            Object.values(state.conflicts).some(
              (conflict) => conflict.id === id && conflict.resolution === null,
            )
          )
            throw new Error('resolve schedule conflict first');
          const previous = state.entries[id];
          if (!previous || previous.deleted) throw new Error('schedule not found');
          state.entries[id] = {
            ...previous,
            source: null,
            revision: previous.revision + 1,
            deleted: true,
          };
        },
        setPending: async (id, pending) => {
          assertScheduleId(id);
          const previous = state.entries[id];
          if (!previous) throw new Error('schedule not found');
          state.entries[id] = { ...previous, pending };
        },
        setSync: async (id, sync) => {
          assertScheduleId(id);
          const previous = state.entries[id];
          if (!previous) throw new Error('schedule not found');
          state.entries[id] = { ...previous, sync };
        },
        setOutbox: async (id, outbox) => {
          assertScheduleId(id);
          const previous = state.entries[id];
          if (!previous) throw new Error('schedule not found');
          state.entries[id] = {
            ...previous,
            outbox: outbox === null ? null : outboxSchema.parse(outbox),
          };
        },
        setLifecycle: async (id, lifecycle) => {
          assertScheduleId(id);
          const previous = state.entries[id];
          if (!previous) throw new Error('schedule not found');
          state.entries[id] = {
            ...previous,
            lifecycle: lifecycle === null ? null : lifecycleSchema.parse(lifecycle),
          };
        },
        setRemoteDeleted: async (id, deleted) => {
          assertScheduleId(id);
          const previous = state.entries[id];
          if (!previous) throw new Error('schedule not found');
          state.entries[id] = { ...previous, remoteDeleted: deleted };
        },
        applyRemoteIfRevision: async (id, expectedRevision, event) => {
          assertScheduleId(id);
          if (event !== null && event.id !== id) throw new Error('schedule id mismatch');
          const previous = state.entries[id];
          if (!previous || previous.deleted || previous.revision !== expectedRevision) return false;
          if (event === null) await transaction.remove(id);
          else await transaction.write(event);
          return true;
        },
        applyRemoteOrRecord: async (conflictId, id, expectedRevision, event) => {
          assertConflictId(conflictId);
          assertScheduleId(id);
          if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0)
            throw new Error('invalid revision');
          if (event !== null && event.id !== id) throw new Error('schedule id mismatch');
          const remoteSource = event === null ? null : serializeEvent(event);
          if (remoteSource !== null) parseEvent(id, remoteSource);
          const previousConflict = Object.hasOwn(state.conflicts, conflictId)
            ? state.conflicts[conflictId]
            : undefined;
          if (previousConflict) {
            if (
              previousConflict.id !== id ||
              previousConflict.expectedRevision !== expectedRevision ||
              previousConflict.remoteSource !== remoteSource
            )
              throw new Error('conflict id already used');
            return previousConflict.resolution === 'applied' ? 'applied' : 'conflict';
          }
          const previous = state.entries[id];
          if (!previous) throw new Error('schedule not found');
          if (await transaction.applyRemoteIfRevision(id, expectedRevision, event)) {
            state.conflicts[conflictId] = {
              id,
              expectedRevision,
              observedRevision: previous.revision,
              localSource: previous.source,
              remoteSource,
              resolution: 'applied',
            };
            return 'applied';
          }
          state.conflicts[conflictId] = {
            id,
            expectedRevision,
            observedRevision: previous.revision,
            localSource: previous.source,
            remoteSource,
            resolution: null,
          };
          return 'conflict';
        },
        resolveConflict: async (conflictId, choice) => {
          assertConflictId(conflictId);
          if (state.conflicts[conflictId]?.google)
            throw new Error('Google conflict requires verified resolution');
          return resolveStoredConflict(conflictId, choice);
        },
      };
      const result = await task(transaction);
      state.generation += 1;
      const validated = stateSchema.parse(state);
      await atomicWriteFile(paths.state, JSON.stringify(validated), this.onWriteStep);
      return result;
    } finally {
      release();
    }
  }
}

function assertConflictId(id: string): void {
  if (!/^[A-Za-z0-9-]{1,100}$/u.test(id)) throw new Error('invalid conflict id');
}

function isMissing(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT';
}

async function rejectSymlink(filename: string): Promise<void> {
  try {
    if ((await lstat(filename)).isSymbolicLink()) throw new Error('symlink is not supported');
  } catch (error) {
    if (!isMissing(error)) throw error;
  }
}
