type Outcome = 'sent' | 'unchanged' | 'conflict' | 'uncertain' | 'stale' | 'unsupported';
type Reconciliation =
  { kind: 'conflict'; conflictId: string } | { kind: 'uncertain' | 'stale' | 'unsupported' };
type Dependencies = {
  verify: () => Promise<void>;
  pending: () => Promise<string[]>;
  recover: (id: string) => Promise<Outcome>;
  pull: () => Promise<'synced' | 'deferred'>;
  candidates: () => Promise<string[]>;
  send: (id: string) => Promise<Outcome>;
  reconcile: (id: string) => Promise<Reconciliation>;
};
type Summary = { sent: number; deferred: number };

/** The caller must supply verified account and app-created calendar checks. */
export function createGoogleSyncRunner(deps: Dependencies): () => Promise<Summary> {
  let running: Promise<Summary> | undefined;
  return async () => {
    if (running) return running;
    running = (async () => {
      try {
        await deps.verify();
        let sent = 0;
        let deferred = 0;
        const pending = await deps.pending();
        if (new Set(pending).size !== pending.length) throw new Error();
        for (const id of pending) {
          await deps.verify();
          const outcome = await deps.recover(id);
          if (outcome === 'sent') sent++;
          else if (outcome === 'conflict' || outcome === 'uncertain') {
            await deps.verify();
            await deps.reconcile(id);
            deferred++;
          } else if (outcome !== 'unchanged') deferred++;
        }
        if (deferred) return { sent, deferred };
        if ((await deps.pull()) === 'deferred') return { sent, deferred: 1 };
        const ids = await deps.candidates();
        if (new Set(ids).size !== ids.length) throw new Error();
        for (const id of ids) {
          await deps.verify();
          const outcome = await deps.send(id);
          if (outcome === 'sent') sent++;
          else if (outcome === 'conflict' || outcome === 'uncertain') {
            await deps.verify();
            await deps.reconcile(id);
            deferred++;
          } else if (outcome !== 'unchanged') deferred++;
        }
        return { sent, deferred };
      } catch {
        throw new Error('Google synchronization failed');
      }
    })();
    try {
      return await running;
    } finally {
      running = undefined;
    }
  };
}
