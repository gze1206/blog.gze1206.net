import { expect, it, vi } from 'vitest';
import { runInboundSmoke } from './calendarInboundSmoke.js';

const fake = vi.hoisted(() => ({ mkdtemp: vi.fn(), migrate: vi.fn(), rm: vi.fn() }));
vi.mock('./calendarSmokeSession.js', () => ({ createSmokeInboundSession: async () => ({}) }));
vi.mock('node:fs/promises', () => ({ mkdtemp: fake.mkdtemp, rm: fake.rm }));
vi.mock('../server/adapters/unifiedScheduleStore.js', () => ({
  UnifiedScheduleStore: class {
    migrate = fake.migrate;
  },
}));

it.each(['creation', 'migration'])(
  'marks workspace %s failures before doing work',
  async (failure) => {
    fake.mkdtemp.mockReset().mockResolvedValue('synthetic');
    fake.migrate.mockReset().mockResolvedValue(undefined);
    fake.rm.mockReset().mockResolvedValue(undefined);
    if (failure === 'creation') fake.mkdtemp.mockRejectedValue(new Error('private path'));
    else fake.migrate.mockRejectedValue(new Error('private path'));
    const onStage = vi.fn();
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
        onStage,
      }),
    ).rejects.toThrow();
    expect(onStage).toHaveBeenLastCalledWith('WORKSPACE');
  },
);
