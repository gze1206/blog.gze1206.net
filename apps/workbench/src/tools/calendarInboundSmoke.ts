import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { UnifiedScheduleStore } from '../server/adapters/unifiedScheduleStore.js';
import { createSmokeInboundSession } from './calendarSmokeSession.js';

/** Explicit isolated synthetic scenarios. No caller-selected event or calendar. */
export async function runInboundSmoke(
  input: Parameters<typeof createSmokeInboundSession>[0],
): Promise<'mirrored'> {
  const session = await createSmokeInboundSession(input);
  const samples = [
    {
      title: 'Synthetic inbound timed',
      start: { dateTime: '2026-12-03T10:00:00Z' },
      end: { dateTime: '2026-12-03T11:00:00Z' },
      date: '2026-12-03',
      endDate: undefined,
      time: '10:00',
      endTime: '11:00',
    },
    {
      title: 'Synthetic inbound all-day',
      start: { date: '2026-12-01' },
      end: { date: '2026-12-03' },
      date: '2026-12-01',
      endDate: '2026-12-02',
      time: undefined,
      endTime: undefined,
    },
  ];
  for (const sample of samples) {
    input.onStage?.('WORKSPACE');
    const root = await mkdtemp(join(tmpdir(), 'calendar-inbound-smoke-'));
    let id: string | undefined;
    let cleanup = false;
    try {
      const store = new UnifiedScheduleStore(root);
      await store.migrate();
      input.onStage?.('WRITE');
      id = await session.create({ summary: sample.title, start: sample.start, end: sample.end });
      cleanup = true;
      const localId = '01ARZ3NDEKTSV4RRFFQ69G5FAV';
      input.onStage?.('PULL');
      input.onPullDiagnostic?.('INITIAL', 'UNKNOWN');
      if ((await session.syncInbound(store, () => localId, 'INITIAL')) !== 'synced') {
        input.onPullDiagnostic?.('INITIAL', 'ADAPTER_DEFERRED');
        throw new Error('inbound smoke deferred');
      }
      const event = await store.read(localId);
      if (!event) input.onPullDiagnostic?.('INITIAL', 'NO_CONFIRMED_REMOTE');
      if (
        !event ||
        event.title !== sample.title ||
        event.date !== sample.date ||
        event.endDate !== sample.endDate ||
        event.time !== sample.time ||
        event.endTime !== sample.endTime
      ) {
        if (event) input.onPullDiagnostic?.('INITIAL', 'FIXTURE_MISMATCH');
        throw new Error('inbound smoke mismatch');
      }
      input.onStage?.('WRITE');
      await session.update(id, { summary: `${sample.title} updated` });
      input.onStage?.('PULL');
      input.onPullDiagnostic?.('UPDATE', 'UNKNOWN');
      if (
        (await session.syncInbound(new UnifiedScheduleStore(root), () => localId, 'UPDATE')) !==
        'synced'
      ) {
        input.onPullDiagnostic?.('UPDATE', 'ADAPTER_DEFERRED');
        throw new Error('inbound smoke deferred');
      }
      if ((await store.read(localId))?.title !== `${sample.title} updated`) {
        input.onPullDiagnostic?.('UPDATE', 'FIXTURE_MISMATCH');
        throw new Error('inbound smoke mismatch');
      }
      cleanup = false;
      try {
        await session.remove(id);
      } catch (error) {
        input.onStage?.('CLEANUP');
        throw error;
      }
      input.onStage?.('PULL');
      input.onPullDiagnostic?.('CANCEL', 'UNKNOWN');
      if (
        (await session.syncInbound(new UnifiedScheduleStore(root), () => localId, 'CANCEL')) !==
        'synced'
      ) {
        input.onPullDiagnostic?.('CANCEL', 'ADAPTER_DEFERRED');
        throw new Error('inbound smoke deferred');
      }
      if ((await store.read(localId)) !== null) {
        input.onPullDiagnostic?.('CANCEL', 'FIXTURE_MISMATCH');
        throw new Error('inbound smoke mismatch');
      }
    } finally {
      try {
        if (id && cleanup) {
          try {
            await session.remove(id);
          } catch (error) {
            input.onStage?.('CLEANUP');
            // Cleanup failures must override earlier errors.
            // eslint-disable-next-line no-unsafe-finally
            throw error;
          }
        }
      } finally {
        try {
          await rm(root, { recursive: true, force: true });
        } catch (error) {
          input.onStage?.('CLEANUP');
          // Cleanup failures must override earlier errors.
          // eslint-disable-next-line no-unsafe-finally
          throw error;
        }
      }
    }
  }
  return 'mirrored';
}
