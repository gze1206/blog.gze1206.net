import { expect, it } from 'vitest';
import { runInboundCli } from './calendarInboundDiagnostics.js';

it('emits ready only after browser handoff succeeds', async () => {
  const lines: string[] = [];
  await runInboundCli(
    async ({ ready }) => {
      ready();
      return 2;
    },
    (line) => lines.push(line),
  );
  expect(lines).toEqual(['INBOUND_READY', 'INBOUND_COMPLETE 2']);
});

it.each(['IDENTITY', 'LEDGER', 'WORKSPACE', 'WRITE', 'PULL', 'CLEANUP'] as const)(
  'reports fixed %s failure without error data',
  async (stage) => {
    const lines: string[] = [];
    await expect(
      runInboundCli(
        async ({ setStage }) => {
          setStage(stage);
          throw new Error('private secret');
        },
        (line) => lines.push(line),
      ),
    ).rejects.toThrow('inbound stopped');
    expect(lines).toEqual([`INBOUND_${stage}_FAILED`]);
  },
);

it('emits only fixed pull phase and reason when pull fails', async () => {
  const lines: string[] = [];
  await expect(
    runInboundCli(
      async ({ setStage, setPullDiagnostic }) => {
        setStage('PULL');
        setPullDiagnostic('INITIAL', 'LIST_MALFORMED');
        throw new Error('private');
      },
      (line) => lines.push(line),
    ),
  ).rejects.toThrow('inbound stopped');
  expect(lines).toEqual(['INBOUND_PULL_INITIAL_LIST_MALFORMED', 'INBOUND_PULL_FAILED']);
});

it('emits a validated numeric list status without leaking arbitrary values', async () => {
  for (const [status, suffix] of [
    [403, '_403'],
    [12, ''],
    [1000, ''],
    [400.5, ''],
  ] as const) {
    const lines: string[] = [];
    await expect(
      runInboundCli(
        async ({ setStage, setPullDiagnostic }) => {
          setStage('PULL');
          setPullDiagnostic('UPDATE', 'LIST_HTTP_STATUS', status);
          throw new Error('secret');
        },
        (line) => lines.push(line),
      ),
    ).rejects.toThrow();
    expect(lines[0]).toBe(`INBOUND_PULL_UPDATE_LIST_HTTP_STATUS${suffix}`);
  }
});

it('preserves a specific adapter reason over the generic fallback', async () => {
  const lines: string[] = [];
  await expect(
    runInboundCli(
      async ({ setStage, setPullDiagnostic }) => {
        setStage('PULL');
        setPullDiagnostic('INITIAL', 'UNSUPPORTED_SHAPE');
        setPullDiagnostic('INITIAL', 'ADAPTER_DEFERRED');
        throw new Error('private');
      },
      (line) => lines.push(line),
    ),
  ).rejects.toThrow();
  expect(lines).toEqual(['INBOUND_PULL_INITIAL_UNSUPPORTED_SHAPE', 'INBOUND_PULL_FAILED']);
});
