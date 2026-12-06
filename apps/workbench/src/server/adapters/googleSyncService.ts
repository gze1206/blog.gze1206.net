/** Serial periodic execution. Stop waits for an in-flight operation. */
export function startGoogleSyncService(
  sync: () => Promise<{ deferred: number }>,
  intervalMs: number,
  report: (status: 'complete' | 'deferred' | 'failed') => void,
): () => Promise<void> {
  if (!Number.isSafeInteger(intervalMs) || intervalMs < 60000) throw new Error('invalid interval');
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let running: Promise<void> = Promise.resolve();
  const run = () => {
    running = Promise.resolve()
      .then(sync)
      .then(
        (result) => report(result.deferred ? 'deferred' : 'complete'),
        () => report('failed'),
      )
      .then(() => {
        if (!stopped) timer = setTimeout(run, intervalMs);
      });
  };
  run();
  return async () => {
    stopped = true;
    if (timer !== undefined) clearTimeout(timer);
    await running;
  };
}
