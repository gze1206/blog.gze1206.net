import { describe, expect, it, vi } from 'vitest';
import { startGoogleSyncService } from './googleSyncService.js';

describe('GH-208 AC-5 production sync service', () => {
  it('runs at startup, never overlaps, retries after an error and stops cleanly', async () => {
    vi.useFakeTimers();
    let release!: () => void;
    const sync = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise<{ deferred: number }>((resolve) => {
            release = () => resolve({ deferred: 0 });
          }),
      )
      .mockRejectedValueOnce(new Error('private'))
      .mockResolvedValue({ deferred: 0 });
    const report = vi.fn();
    const stop = startGoogleSyncService(sync, 60000, report);
    await vi.advanceTimersByTimeAsync(180000);
    expect(sync).toHaveBeenCalledTimes(1);
    release();
    await vi.advanceTimersByTimeAsync(60000);
    expect(sync).toHaveBeenCalledTimes(2);
    expect(report).toHaveBeenCalledWith('failed');
    await vi.advanceTimersByTimeAsync(60000);
    expect(sync).toHaveBeenCalledTimes(3);
    expect(report).toHaveBeenCalledWith('complete');
    await stop();
    await vi.advanceTimersByTimeAsync(120000);
    expect(sync).toHaveBeenCalledTimes(3);
    vi.useRealTimers();
  });
});
