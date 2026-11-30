import { describe, expect, it } from 'vitest';
import {
  allDayFromRemote,
  allDayToRemote,
  timedToRemote,
  planChange,
  stableRemoteId,
  retry,
  collectChanges,
  type Snapshot,
} from './model.js';
import { FakeCalendar, TransientError } from './fake.js';

const a: Snapshot = { title: 'a' };
const b: Snapshot = { title: 'b' };
const c: Snapshot = { title: 'c' };

describe('NOR-258 pure sync model', () => {
  it('NOR-258 AC-1: inclusive all-day end round trips across leap day', () => {
    expect(allDayToRemote('2024-02-28', '2024-02-29')).toEqual({
      start: '2024-02-28',
      end: '2024-03-01',
    });
    expect(allDayFromRemote('2024-02-28', '2024-03-01')).toEqual({
      start: '2024-02-28',
      end: '2024-02-29',
    });
    expect(() => allDayFromRemote('2024-03-01', '2024-03-01')).toThrow();
  });
  it('NOR-258 AC-2: resolves an explicit zone and rejects gap and fold', () => {
    expect(timedToRemote('2024-01-01', '09:00', '2024-01-01', '10:00', 'Asia/Seoul')).toEqual({
      start: '2024-01-01T00:00:00.000Z',
      end: '2024-01-01T01:00:00.000Z',
    });
    expect(() =>
      timedToRemote('2024-03-10', '02:30', '2024-03-10', '03:30', 'America/New_York'),
    ).toThrow();
    expect(() =>
      timedToRemote('2024-11-03', '01:30', '2024-11-03', '02:30', 'America/New_York'),
    ).toThrow();
  });
  it('NOR-258 AC-3: plans changes and preserves concurrent modifications', () => {
    expect(planChange(a, b, a)).toEqual({ kind: 'push', value: b });
    expect(planChange(a, a, b)).toEqual({ kind: 'pull', value: b });
    expect(planChange(a, null, a)).toEqual({ kind: 'push', value: null });
    expect(planChange(a, a, null)).toEqual({ kind: 'pull', value: null });
    expect(planChange(a, b, c)).toEqual({ kind: 'conflict' });
    expect(planChange(a, null, b)).toEqual({ kind: 'conflict' });
    expect(planChange(a, b, b)).toEqual({ kind: 'unchanged' });
  });
  it('NOR-258 AC-4: lost insert response can be retried without duplicates', async () => {
    const remote = new FakeCalendar();
    remote.loseNextInsertResponse = true;
    const id = stableRemoteId('01ARZ3NDEKTSV4RRFFQ69G5FAV');
    await retry(() => remote.insert(id, a), 2);
    expect(remote.events.size).toBe(1);
    expect(remote.events.get(id)).toEqual(a);
    await expect(remote.insert(id, b)).rejects.toThrow();
  });
  it('NOR-258 AC-3: fake remote changes and deletions are visible incrementally', async () => {
    const remote = new FakeCalendar();
    await remote.insert('event1', a);
    const initial = await collectChanges(remote, null);
    await remote.update('event1', b);
    await remote.remove('event1');
    const incremental = await collectChanges(remote, initial.cursor);
    expect(incremental.changes).toEqual([
      { id: 'event1', value: b },
      { id: 'event1', value: null },
    ]);
  });
  it('NOR-258 AC-5: retries transient errors but stops on permanent errors', async () => {
    let calls = 0;
    expect(
      await retry(async () => {
        if (++calls < 3) throw new TransientError();
        return 7;
      }, 3),
    ).toBe(7);
    expect(calls).toBe(3);
    calls = 0;
    await expect(
      retry(async () => {
        calls++;
        throw new Error('permanent');
      }, 3),
    ).rejects.toThrow('permanent');
    expect(calls).toBe(1);
  });
  it('NOR-258 AC-6: invalid cursor requests full rescan and returns token only after last page', async () => {
    const remote = new FakeCalendar();
    await remote.insert('event1', a);
    await remote.insert('event2', b);
    remote.expireTokens();
    const result = await collectChanges(remote, 'old');
    expect(result.kind).toBe('full');
    expect(result.changes).toHaveLength(2);
    expect(result.cursor).toBeTruthy();
    remote.failPage = 2;
    await expect(collectChanges(remote, null)).rejects.toThrow();
  });
});
