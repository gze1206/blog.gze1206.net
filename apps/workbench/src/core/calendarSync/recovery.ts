import type { Snapshot } from './model.js';

export interface Pending {
  readonly id: string;
  readonly value: Snapshot | null;
  readonly etag: string | null;
  readonly phase: 'pending' | 'done';
}
export interface Journal {
  load(): Promise<Pending | null>;
  save(value: Pending): Promise<void>;
}
export class MemoryJournal implements Journal {
  private state: Pending | null = null;
  async load() {
    return this.state === null ? null : structuredClone(this.state);
  }
  async save(value: Pending) {
    this.state = structuredClone(value);
  }
}
export class ConflictError extends Error {}
export interface VersionedRemote {
  get(id: string): Promise<{ value: Snapshot; etag: string } | null>;
  hasReceipt(key: string): Promise<boolean>;
  create(id: string, value: Snapshot, key?: string): Promise<string>;
  update(id: string, value: Snapshot, etag: string, key?: string): Promise<string>;
  remove(id: string, etag: string, key?: string): Promise<void>;
}
function same(a: Snapshot, b: Snapshot) {
  return (['title', 'date', 'endDate', 'time', 'endTime', 'location', 'notes'] as const).every(
    (key) => a[key] === b[key],
  );
}
/** Isolated experiment: delete recovery assumes this dedicated ID has one writer. */
export async function runPending(
  journal: Journal,
  remote: VersionedRemote,
): Promise<'done' | 'conflict'> {
  const pending = await journal.load();
  if (!pending || pending.phase === 'done') return 'done';
  const current = await remote.get(pending.id);
  const key = JSON.stringify([pending.id, pending.etag, pending.value]);
  const receipt = await remote.hasReceipt(key);
  if (pending.value === null && current === null && receipt) {
    await journal.save({ ...pending, phase: 'done' });
    return 'done';
  }
  if (pending.value !== null && current !== null && same(current.value, pending.value) && receipt) {
    await journal.save({ ...pending, etag: current.etag, phase: 'done' });
    return 'done';
  }
  if (
    (pending.etag === null && current !== null) ||
    (pending.etag !== null && current?.etag !== pending.etag)
  )
    return 'conflict';
  try {
    let etag = pending.etag;
    if (pending.value === null) {
      if (etag === null) return 'conflict';
      await remote.remove(pending.id, etag, key);
    } else if (etag === null) etag = await remote.create(pending.id, pending.value, key);
    else etag = await remote.update(pending.id, pending.value, etag, key);
    await journal.save({ ...pending, etag, phase: 'done' });
    return 'done';
  } catch (error) {
    if (error instanceof ConflictError) return 'conflict';
    throw error;
  }
}
export async function retryWithBackoff<T>(
  operation: () => Promise<T>,
  maxAttempts: number,
  wait: (ms: number) => Promise<void>,
  transient: (error: unknown) => boolean,
): Promise<T> {
  if (!Number.isSafeInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 10)
    throw new Error('invalid attempts');
  for (let attempt = 0; ; attempt++) {
    try {
      return await operation();
    } catch (error) {
      if (attempt + 1 >= maxAttempts || !transient(error)) throw error;
      await wait(Math.min(100 * 2 ** attempt, 10_000));
    }
  }
}
export class FakeVersionedRemote implements VersionedRemote {
  readonly events = new Map<string, { value: Snapshot; etag: string }>();
  loseResponse = false;
  private next = 0;
  private receipts = new Set<string>();
  async hasReceipt(key: string) {
    return this.receipts.has(key);
  }
  async get(id: string) {
    return this.events.get(id) ?? null;
  }
  async create(id: string, value: Snapshot, key?: string) {
    if (this.events.has(id)) throw new ConflictError();
    const etag = String(++this.next);
    this.events.set(id, { value: structuredClone(value), etag });
    if (key !== undefined) this.receipts.add(key);
    this.maybeFail();
    return etag;
  }
  async update(id: string, value: Snapshot, etag: string, key?: string) {
    if (this.events.get(id)?.etag !== etag) throw new ConflictError();
    const next = String(++this.next);
    this.events.set(id, { value: structuredClone(value), etag: next });
    if (key !== undefined) this.receipts.add(key);
    this.maybeFail();
    return next;
  }
  async remove(id: string, etag: string, key?: string) {
    if (this.events.get(id)?.etag !== etag) throw new ConflictError();
    this.events.delete(id);
    if (key !== undefined) this.receipts.add(key);
    this.maybeFail();
  }
  private maybeFail() {
    if (this.loseResponse) {
      this.loseResponse = false;
      throw new Error('lost response');
    }
  }
}
