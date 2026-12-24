import { CursorExpiredError, TransientError } from './remote.js';
import type { CalendarRemote, Change, Snapshot } from './model.js';
export { TransientError } from './remote.js';

/** Test double only: insert verifies an existing payload when retrying an uncertain result. */
export class FakeCalendar implements CalendarRemote {
  readonly events = new Map<string, Snapshot>();
  loseNextInsertResponse = false;
  failPage = 0;
  private generation = 0;
  private changes: Change[] = [];
  async insert(id: string, value: Snapshot): Promise<void> {
    const existing = this.events.get(id);
    if (existing && existing.title !== value.title) throw new Error('ID collision');
    if (!existing) this.changes.push({ id, value });
    this.events.set(id, value);
    if (this.loseNextInsertResponse) {
      this.loseNextInsertResponse = false;
      throw new TransientError();
    }
  }
  async update(id: string, value: Snapshot): Promise<void> {
    if (!this.events.has(id)) throw new Error('missing');
    this.events.set(id, value);
    this.changes.push({ id, value });
  }
  async remove(id: string): Promise<void> {
    if (!this.events.delete(id)) throw new Error('missing');
    this.changes.push({ id, value: null });
  }
  expireTokens(): void {
    this.generation++;
  }
  async list(cursor: string | null, page: string | null) {
    const prefix = `generation-${this.generation}:`;
    if (cursor !== null && !cursor.startsWith(prefix)) throw new CursorExpiredError();
    const index = page === null ? 0 : Number(page);
    if (this.failPage === index + 1) throw new Error('page failure');
    const items =
      cursor === null
        ? [...this.events].map(([id, value]) => ({ id, value }))
        : this.changes.slice(Number(cursor.slice(prefix.length)));
    return {
      changes: items.slice(index, index + 1),
      ...(index + 1 < items.length
        ? { nextPage: String(index + 1) }
        : { nextCursor: `generation-${this.generation}:${this.changes.length}` }),
    };
  }
}
