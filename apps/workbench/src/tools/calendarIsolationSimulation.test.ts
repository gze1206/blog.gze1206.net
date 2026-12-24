import { describe, expect, it, vi } from 'vitest';
import { createSimulatedSession } from './calendarIsolationSimulation.js';

const scopes = ['openid', 'https://www.googleapis.com/auth/calendar.app.created'];
const grant = {
  accessToken: 'synthetic-access',
  idToken: 'synthetic-id',
  nonce: 'synthetic-nonce',
  scopes,
};
const verify = vi.fn(async () => ({ subject: 'test-subject', nonce: 'synthetic-nonce' }));

describe('NOR-258 AC-26 synthetic isolated session', () => {
  it('uses only the returned calendar and original grant for event requests', async () => {
    const insert = vi.fn(async () => ({ id: 'dedicated-id' }));
    const event = vi.fn(async () => undefined);
    const session = await createSimulatedSession({
      grant,
      expectedSubject: 'test-subject',
      verify,
      insert,
      event,
    });
    await session.requestEvent();
    expect(insert).toHaveBeenCalledWith('synthetic-access');
    expect(event).toHaveBeenCalledWith('synthetic-access', 'dedicated-id');
  });
  it.each([
    {
      grant: { ...grant, scopes: [...scopes, 'https://www.googleapis.com/auth/calendar'] },
      expectedSubject: 'test-subject',
    },
    { grant, expectedSubject: 'another-subject' },
    { grant: { ...grant, nonce: 'other' }, expectedSubject: 'test-subject' },
  ])(
    'rejects mismatched scope or identity before calendar or event calls',
    async ({ grant: input, expectedSubject }) => {
      const insert = vi.fn();
      const event = vi.fn();
      await expect(
        createSimulatedSession({ grant: input, expectedSubject, verify, insert, event }),
      ).rejects.toThrow();
      expect(insert).not.toHaveBeenCalled();
      expect(event).not.toHaveBeenCalled();
    },
  );
  it('rejects ambiguous calendar insert responses', async () => {
    const event = vi.fn();
    await expect(
      createSimulatedSession({
        grant,
        expectedSubject: 'test-subject',
        verify,
        insert: async () => ({ id: 'primary' }),
        event,
      }),
    ).rejects.toThrow();
    expect(event).not.toHaveBeenCalled();
  });
});
