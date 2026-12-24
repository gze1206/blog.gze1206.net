import { get } from 'node:http';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { generate } from 'oidc-token-hash';
import { describe, expect, it, vi } from 'vitest';
import { createTestSession } from './calendarTestSession.js';

const clientId = '123-example.apps.googleusercontent.com';
describe('NOR-258 AC-28 synthetic connected session', () => {
  it.each([
    ['valid', true],
    ['identity', false],
    ['scope', false],
  ] as const)('handles %s grant before calendar access', async (mode, valid) => {
    const pair = await generateKeyPair('RS256', { extractable: true });
    const jwk = { ...(await exportJWK(pair.publicKey)), alg: 'RS256', kid: 'fixture' };
    let nonce = '';
    const transport = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      expect(init?.redirect).toBe('error');
      if (url === 'https://oauth2.googleapis.com/token') {
        const idToken = await new SignJWT({ nonce, at_hash: generate('fixture-token', 'RS256') })
          .setProtectedHeader({ alg: 'RS256', kid: 'fixture' })
          .setIssuer('https://accounts.google.com')
          .setAudience(clientId)
          .setSubject(mode === 'identity' ? 'other' : 'expected-subject')
          .setIssuedAt()
          .setExpirationTime('2m')
          .sign(pair.privateKey);
        return Response.json({
          access_token: 'fixture-token',
          token_type: 'Bearer',
          id_token: idToken,
          scope:
            mode === 'scope'
              ? 'openid https://www.googleapis.com/auth/calendar'
              : 'openid https://www.googleapis.com/auth/calendar.app.created',
        });
      }
      if (url === 'https://www.googleapis.com/oauth2/v3/certs')
        return Response.json({ keys: [jwk] });
      if (url === 'https://www.googleapis.com/calendar/v3/calendars')
        return Response.json({ id: 'dedicated-id' });
      if (url.startsWith('https://www.googleapis.com/calendar/v3/calendars/dedicated-id/events?')) {
        expect(new Headers(init?.headers).get('authorization')).toBe('Bearer fixture-token');
        return Response.json({ items: [], nextSyncToken: 'fixture-cursor' });
      }
      throw new Error('unexpected request');
    });
    const run = createTestSession({
      clientId,
      expectedSubject: 'expected-subject',
      timeoutMs: 1000,
      fetch: transport,
      openBrowser: async (value) => {
        const url = new URL(value);
        nonce = url.searchParams.get('nonce') ?? '';
        expect(url.searchParams.get('scope')).toBe(
          'openid https://www.googleapis.com/auth/calendar.app.created',
        );
        const target = new URL(url.searchParams.get('redirect_uri') ?? '');
        target.searchParams.set('state', url.searchParams.get('state') ?? '');
        target.searchParams.set('code', 'fixture-code');
        await new Promise<void>((resolve, reject) => {
          get(target, (res) => {
            res.resume();
            res.on('end', resolve);
          }).on('error', reject);
        });
      },
    });
    if (valid) {
      const session = await run;
      expect(session.calendarId).toBe('dedicated-id');
      await expect(session.list(null, null)).resolves.toMatchObject({ items: [] });
    } else await expect(run).rejects.toThrow();
    const calledInsert = transport.mock.calls.some(
      ([url]) => url === 'https://www.googleapis.com/calendar/v3/calendars',
    );
    expect(calledInsert).toBe(valid);
  });
});
