import { createHash } from 'node:crypto';
import { get } from 'node:http';
import { describe, expect, it, vi } from 'vitest';
import { authorizeTestCalendar } from './calendarOAuth.js';

const clientId = '123-example.apps.googleusercontent.com';
const scope = 'https://www.googleapis.com/auth/calendar.app.created';
function callback(uri: string): Promise<number> {
  return new Promise((resolve, reject) => {
    get(uri, (response) => {
      response.resume();
      response.on('end', () => resolve(response.statusCode ?? 0));
    }).on('error', reject);
  });
}

describe('NOR-258 AC-23 AC-24 isolated desktop OAuth', () => {
  it('binds an ephemeral IPv4 callback and exchanges one valid code with S256', async () => {
    const exchange = vi.fn(async (endpoint: string, body: URLSearchParams) => {
      expect(endpoint).toBe('https://oauth2.googleapis.com/token');
      expect(body.get('code')).toBe('synthetic-code');
      expect(body.get('grant_type')).toBe('authorization_code');
      expect(
        createHash('sha256')
          .update(body.get('code_verifier') ?? '')
          .digest('base64url'),
      ).toBe(challenge);
      return { access_token: 'synthetic-token', token_type: 'Bearer' };
    });
    let challenge = '';
    const result = await authorizeTestCalendar({
      clientId,
      timeoutMs: 2000,
      exchange,
      openBrowser: async (value) => {
        const url = new URL(value);
        expect(url.origin + url.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
        expect(url.searchParams.get('scope')).toBe(scope);
        expect(url.searchParams.get('code_challenge_method')).toBe('S256');
        challenge = url.searchParams.get('code_challenge') ?? '';
        const redirect = new URL(url.searchParams.get('redirect_uri') ?? '');
        expect(redirect.hostname).toBe('127.0.0.1');
        redirect.searchParams.set('state', url.searchParams.get('state') ?? '');
        redirect.searchParams.set('code', 'synthetic-code');
        expect(await callback(redirect.toString())).toBe(200);
      },
    });
    expect(result).toBe('synthetic-token');
    expect(exchange).toHaveBeenCalledTimes(1);
  });

  it('rejects invalid input before opening a listener or invoking dependencies', async () => {
    const openBrowser = vi.fn();
    const exchange = vi.fn();
    await expect(
      authorizeTestCalendar({ clientId: 'bad client', timeoutMs: 100, openBrowser, exchange }),
    ).rejects.toThrow();
    expect(openBrowser).not.toHaveBeenCalled();
    expect(exchange).not.toHaveBeenCalled();
  });

  it.each(['wrong-state', 'denied', 'duplicate'])('rejects %s without exchange', async (kind) => {
    const exchange = vi.fn();
    await expect(
      authorizeTestCalendar({
        clientId,
        timeoutMs: 1000,
        exchange,
        openBrowser: async (value) => {
          const url = new URL(value);
          const redirect = new URL(url.searchParams.get('redirect_uri') ?? '');
          redirect.searchParams.set(
            'state',
            kind === 'wrong-state' ? 'wrong' : (url.searchParams.get('state') ?? ''),
          );
          if (kind === 'denied') redirect.searchParams.set('error', 'access_denied');
          else redirect.searchParams.append('code', 'synthetic');
          if (kind === 'duplicate') redirect.searchParams.append('code', 'another');
          await callback(redirect.toString());
        },
      }),
    ).rejects.toThrow();
    expect(exchange).not.toHaveBeenCalled();
  });

  it('NOR-258 AC-24 times out and does not exchange', async () => {
    const exchange = vi.fn();
    await expect(
      authorizeTestCalendar({ clientId, timeoutMs: 30, exchange, openBrowser: async () => {} }),
    ).rejects.toThrow();
    expect(exchange).not.toHaveBeenCalled();
  });
});
