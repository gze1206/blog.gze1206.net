import { expect, it, vi } from 'vitest';
import { createGoogleSyncRunner } from './googleSyncRunner.js';

it('GH-208 AC-4 verifies ownership before inbound and each outbound request', async () => {
  const calls: string[] = [];
  const runner = createGoogleSyncRunner({
    pending: async () => [],
    recover: async () => 'unchanged',
    verify: async () => {
      calls.push('verify');
    },
    pull: async () => {
      calls.push('pull');
      return 'synced';
    },
    candidates: async () => ['one', 'two'],
    send: async (id) => {
      calls.push(`send:${id}`);
      return 'sent';
    },
    reconcile: async () => ({ kind: 'uncertain' }),
  });
  expect(await runner()).toEqual({ sent: 2, deferred: 0 });
  expect(calls).toEqual(['verify', 'pull', 'verify', 'send:one', 'verify', 'send:two']);
});

it('GH-208 AC-4 does not send when inbound is deferred or ownership fails', async () => {
  const send = vi.fn();
  const runner = createGoogleSyncRunner({
    pending: async () => [],
    recover: async () => 'unchanged',
    verify: async () => {},
    pull: async () => 'deferred',
    candidates: async () => ['one'],
    send,
    reconcile: async () => ({ kind: 'uncertain' }),
  });
  expect(await runner()).toEqual({ sent: 0, deferred: 1 });
  expect(send).not.toHaveBeenCalled();
  const pull = vi.fn();
  const denied = createGoogleSyncRunner({
    pending: async () => [],
    recover: async () => 'unchanged',
    verify: async () => {
      throw new Error('sensitive');
    },
    pull,
    candidates: async () => [],
    send,
    reconcile: async () => ({ kind: 'uncertain' }),
  });
  await expect(denied()).rejects.toThrow('Google synchronization failed');
  expect(pull).not.toHaveBeenCalled();
  expect(send).not.toHaveBeenCalled();
});

it('GH-208 AC-4 reconciles uncertain or conflicted sends without replaying writes', async () => {
  const send = vi.fn(async (_id: string) => 'uncertain' as const);
  const reconcile = vi.fn(async (_id: string) => ({
    kind: 'conflict' as const,
    conflictId: 'synthetic',
  }));
  const runner = createGoogleSyncRunner({
    pending: async () => [],
    recover: async () => 'unchanged',
    verify: async () => {},
    pull: async () => 'synced',
    candidates: async () => ['one'],
    send,
    reconcile,
  });
  expect(await runner()).toEqual({ sent: 0, deferred: 1 });
  expect(send).toHaveBeenCalledOnce();
  expect(reconcile).toHaveBeenCalledOnce();
});

it('GH-208 AC-4 reconciles a pending operation before pulling remote changes', async () => {
  const calls: string[] = [];
  const runner = createGoogleSyncRunner({
    verify: async () => {
      calls.push('verify');
    },
    pending: async () => ['one'],
    recover: async (id) => {
      calls.push(`recover:${id}`);
      return 'sent';
    },
    pull: async () => {
      calls.push('pull');
      return 'synced';
    },
    candidates: async () => [],
    send: async () => 'unchanged',
    reconcile: async () => ({ kind: 'uncertain' }),
  });
  expect(await runner()).toEqual({ sent: 1, deferred: 0 });
  expect(calls).toEqual(['verify', 'verify', 'recover:one', 'pull']);
});
