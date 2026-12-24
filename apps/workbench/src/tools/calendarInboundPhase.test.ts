import { expect, it, vi } from 'vitest';
import { runInboundSmoke } from './calendarInboundSmoke.js';

const fake = vi.hoisted(() => ({ phase: 'INITIAL', target: 'UPDATE' }));
vi.mock('node:fs/promises', () => ({ mkdtemp: async () => 'fixture', rm: async () => {} }));
vi.mock('./calendarSmokeSession.js', () => ({
  createSmokeInboundSession: async () => ({
    create: async () => 'fixture',
    update: async () => {},
    remove: async () => {},
    syncInbound: async (_store: unknown, _id: unknown, phase: string) => {
      fake.phase = phase;
      return 'synced';
    },
  }),
}));
vi.mock('../server/adapters/unifiedScheduleStore.js', () => ({
  UnifiedScheduleStore: class {
    async migrate() {}
    async read() {
      if (fake.phase === 'INITIAL')
        return {
          title: 'Synthetic inbound timed',
          date: '2026-12-03',
          time: '10:00',
          endTime: '11:00',
        };
      if (fake.phase === 'UPDATE' && fake.target === 'CANCEL')
        return { title: 'Synthetic inbound timed updated' };
      return { title: 'wrong' };
    }
  },
}));

it.each(['UPDATE', 'CANCEL'] as const)('reports a fixture mismatch in %s', async (phase) => {
  fake.phase = 'INITIAL';
  const diagnostics: string[] = [];
  fake.target = phase;
  await expect(
    runInboundSmoke({
      home: '',
      repo: '',
      subjectFile: '',
      clientId: '',
      project: '',
      email: '',
      openBrowser: async () => {},
      fetch,
      onPullDiagnostic: (p, reason) => diagnostics.push(`${p}_${reason}`),
    }),
  ).rejects.toThrow('inbound smoke mismatch');
  expect(diagnostics.at(-1)).toBe(`${phase}_FIXTURE_MISMATCH`);
});
