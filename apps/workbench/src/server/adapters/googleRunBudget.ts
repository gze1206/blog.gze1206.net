type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

/** One scope at a time; callers keep their synchronization lock until run returns. */
export function createGoogleRunBudget(transport: Fetch) {
  let current: AbortController | undefined;
  return {
    fetch: async (url: string, init: RequestInit = {}): Promise<Response> => {
      const active = current;
      if (!active || active.signal.aborted) throw new Error('Google run unavailable');
      const signal = init.signal ? AbortSignal.any([active.signal, init.signal]) : active.signal;
      return transport(url, { ...init, signal });
    },
    run: async <T>(task: () => Promise<T>, timeoutMs = 120000): Promise<T> => {
      if (current || !Number.isSafeInteger(timeoutMs) || timeoutMs < 1)
        throw new Error('Google run unavailable');
      const controller = new AbortController();
      current = controller;
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const result = await task();
        if (controller.signal.aborted) throw new Error('Google run timed out');
        return result;
      } finally {
        clearTimeout(timer);
        controller.abort();
        current = undefined;
      }
    },
  };
}
