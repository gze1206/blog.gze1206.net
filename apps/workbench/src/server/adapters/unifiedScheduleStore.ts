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
import { acquireCalendarSyncLock } from './calendarSyncLock.js';
import { resolveWorkspacePath } from './paths.js';

const syncSchema = z
  .object({
    id: z.string().min(1),
    etag: z.string().min(1),
    base: z.string(),
  })
  .strict();
const entrySchema = z
  .object({
    source: z.string().nullable(),
    revision: z.number().int().nonnegative(),
    pending: z.enum(['create', 'update', 'delete']).nullable(),
    deleted: z.boolean(),
    sync: syncSchema.nullable(),
  })
  .strict();
const stateSchema = z
  .object({
    format: z.literal(2),
    generation: z.number().int().nonnegative(),
    entries: z.record(z.string(), entrySchema),
  })
  .strict();
type State = z.infer<typeof stateSchema>;
type Entry = z.infer<typeof entrySchema>;

export interface UnifiedTransaction {
  read(id: string): Promise<ScheduleEvent | null>;
  write(event: ScheduleEvent): Promise<void>;
  remove(id: string): Promise<void>;
  setPending(id: string, pending: Entry['pending']): Promise<void>;
  setSync(id: string, sync: Entry['sync']): Promise<void>;
  applyRemoteIfRevision(
    id: string,
    expectedRevision: number,
    event: ScheduleEvent | null,
  ): Promise<boolean>;
}

/** Isolated prototype: callers must fence legacy writers and must not use this in production yet. */
export class UnifiedScheduleStore {
  constructor(
    private readonly root: string,
    private readonly onWriteStep?: (step: AtomicWriteStep) => void,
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
    const state = stateSchema.parse(JSON.parse(await readFile(filename, 'utf8')));
    for (const [id, entry] of Object.entries(state.entries)) {
      assertScheduleId(id);
      if (entry.deleted !== (entry.source === null)) throw new Error('invalid tombstone');
      if (entry.source !== null) parseEvent(id, entry.source);
    }
    return state;
  }

  async migrate(): Promise<number> {
    const paths = await this.paths();
    const release = acquireCalendarSyncLock(paths.lock);
    try {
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
      await atomicWriteFile(paths.state, JSON.stringify({ format: 2, generation: 0, entries }));
      return Object.keys(entries).length;
    } finally {
      release();
    }
  }

  async inspect(id: string): Promise<Entry | null> {
    assertScheduleId(id);
    const paths = await this.paths();
    return (await this.load(paths.state)).entries[id] ?? null;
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
      const state = await this.load(paths.state);
      const transaction: UnifiedTransaction = {
        read: async (id) => {
          assertScheduleId(id);
          const source = state.entries[id]?.source;
          return source == null ? null : parseEvent(id, source);
        },
        write: async (event) => {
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
          };
        },
        remove: async (id) => {
          assertScheduleId(id);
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
        applyRemoteIfRevision: async (id, expectedRevision, event) => {
          assertScheduleId(id);
          if (event !== null && event.id !== id) throw new Error('schedule id mismatch');
          const previous = state.entries[id];
          if (!previous || previous.deleted || previous.revision !== expectedRevision) return false;
          if (event === null) await transaction.remove(id);
          else await transaction.write(event);
          return true;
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
