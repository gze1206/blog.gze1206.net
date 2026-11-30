import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { FileJournal } from '../../server/adapters/calendarJournal.js';
import { planChange, type Snapshot } from './model.js';
import { FakeVersionedRemote, MemoryJournal, runPending, retryWithBackoff } from './recovery.js';

const original: Snapshot = {
  title: 'meeting',
  date: '2026-12-01',
  endDate: '2026-12-02',
  time: '09:00',
  endTime: '10:00',
  location: 'room',
  notes: 'memo',
};

describe('NOR-258 recovery', () => {
  it('NOR-258 AC-7: every synchronized field participates in comparison', () => {
    for (const changed of [
      { title: 'other' },
      { date: '2026-12-03' },
      { endDate: '2026-12-03' },
      { time: '11:00' },
      { endTime: '12:00' },
      { location: 'elsewhere' },
      { notes: 'other' },
    ])
      expect(planChange(original, { ...original, ...changed }, original).kind).toBe('push');
    expect(
      planChange(original, { ...original, time: undefined, endTime: undefined }, original).kind,
    ).toBe('push');
  });
  it('NOR-258 AC-8: create and tombstone survive a lost response and restart', async () => {
    const journal = new MemoryJournal();
    const remote = new FakeVersionedRemote();
    await journal.save({ id: 'event1', value: original, etag: null, phase: 'pending' });
    remote.loseResponse = true;
    await expect(runPending(journal, remote)).rejects.toThrow();
    expect((await journal.load())?.phase).toBe('pending');
    await runPending(journal, remote);
    expect(remote.events.size).toBe(1);
    const saved = await journal.load();
    expect(saved?.phase).toBe('done');
    await journal.save({ id: 'event1', value: null, etag: saved?.etag ?? null, phase: 'pending' });
    remote.loseResponse = true;
    await expect(runPending(journal, remote)).rejects.toThrow();
    await runPending(journal, remote);
    expect(remote.events.size).toBe(0);
    expect((await journal.load())?.phase).toBe('done');
  });
  it('NOR-258 AC-8: file journal preserves pending intent on a new instance', async () => {
    const directory = await mkdtemp(path.join(tmpdir(), 'calendar-journal-'));
    try {
      const file = path.join(directory, 'journal.json');
      await new FileJournal(file).save({ id: 'event1', value: null, etag: '1', phase: 'pending' });
      expect(await new FileJournal(file).load()).toEqual({
        id: 'event1',
        value: null,
        etag: '1',
        phase: 'pending',
      });
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
  it('NOR-258 AC-8: persisted create recovers after lost response with a new journal instance', async () => {
    const directory = await mkdtemp(path.join(tmpdir(), 'calendar-restart-'));
    try {
      const file = path.join(directory, 'journal.json');
      const remote = new FakeVersionedRemote();
      await new FileJournal(file).save({
        id: 'event1',
        value: original,
        etag: null,
        phase: 'pending',
      });
      remote.loseResponse = true;
      await expect(runPending(new FileJournal(file), remote)).rejects.toThrow();
      expect(await runPending(new FileJournal(file), remote)).toBe('done');
      expect(remote.events.size).toBe(1);
      expect((await new FileJournal(file).load())?.phase).toBe('done');
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
  it('NOR-258 AC-9: stale etag blocks updates and deletes without discarding intent', async () => {
    const journal = new MemoryJournal();
    const remote = new FakeVersionedRemote();
    const etag = await remote.create('event1', original);
    await remote.update('event1', { ...original, title: 'remote' }, etag);
    await journal.save({ id: 'event1', value: null, etag, phase: 'pending' });
    expect(await runPending(journal, remote)).toBe('conflict');
    expect((await journal.load())?.value).toBeNull();
    expect(remote.events.get('event1')?.value.title).toBe('remote');
  });
  it('NOR-258 AC-9: equal remote content without a matching operation receipt is a conflict', async () => {
    const journal = new MemoryJournal();
    const remote = new FakeVersionedRemote();
    await remote.create('event1', original);
    await journal.save({ id: 'event1', value: original, etag: null, phase: 'pending' });
    expect(await runPending(journal, remote)).toBe('conflict');
    expect((await journal.load())?.phase).toBe('pending');
  });
  it('NOR-258 AC-10: retry waits with bounded exponential backoff', async () => {
    const delays: number[] = [];
    let attempts = 0;
    const result = await retryWithBackoff(
      async () => {
        if (++attempts < 3) throw new Error('temporary');
        return 3;
      },
      3,
      async (ms) => {
        delays.push(ms);
      },
      () => true,
    );
    expect(result).toBe(3);
    expect(delays).toEqual([100, 200]);
  });
});
