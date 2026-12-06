export type InboundStage = 'IDENTITY' | 'LEDGER' | 'WORKSPACE' | 'WRITE' | 'PULL' | 'CLEANUP';

export type PullPhase = 'INITIAL' | 'UPDATE' | 'CANCEL';
import type { InboundDeferral } from '../server/adapters/googleCalendarInbound.js';

export type PullReason =
  | InboundDeferral
  | 'LIST_HTTP_STATUS'
  | 'LIST_MALFORMED'
  | 'LIST_JSON'
  | 'GET_JSON'
  | 'LIST_ENVELOPE'
  | 'GET_ENVELOPE'
  | 'LIST_ITEM_IDENTITY'
  | 'LIST_PAGINATION'
  | 'GET_IDENTITY'
  | 'LIST_QUERY_REJECTED'
  | 'ADAPTER_DEFERRED'
  | 'UNSUPPORTED_SHAPE'
  | 'REMOTE_UNCONFIRMED'
  | 'INVALID_PAGES'
  | 'STORE_CONFLICT'
  | 'NO_CONFIRMED_REMOTE'
  | 'FIXTURE_MISMATCH'
  | 'UNKNOWN';

type Diagnostics = {
  setPullDiagnostic: (phase: PullPhase, reason: PullReason, status?: number) => void;
  setStage: (stage: InboundStage) => void;
  ready: () => void;
};

export async function runInboundCli(
  run: (diagnostics: Diagnostics) => Promise<number>,
  emit: (line: string) => void,
): Promise<void> {
  let stage: InboundStage = 'IDENTITY';
  let diagnostic: string | undefined;
  try {
    const count = await run({
      setStage: (value) => {
        stage = value;
      },
      ready: () => emit('INBOUND_READY'),
      setPullDiagnostic: (phase, reason, status) => {
        if (
          reason === 'ADAPTER_DEFERRED' &&
          diagnostic?.startsWith(`INBOUND_PULL_${phase}_`) &&
          !diagnostic.endsWith('_UNKNOWN')
        )
          return;
        const suffix =
          reason === 'LIST_HTTP_STATUS' &&
          status !== undefined &&
          Number.isInteger(status) &&
          status >= 100 &&
          status <= 999
            ? `_${status}`
            : '';
        diagnostic = `INBOUND_PULL_${phase}_${reason}${suffix}`;
      },
    });
    emit(`INBOUND_COMPLETE ${count}`);
  } catch {
    if ((stage as InboundStage) === 'PULL' && diagnostic) emit(diagnostic);
    emit(`INBOUND_${stage}_FAILED`);
    throw new Error('inbound stopped');
  }
}
