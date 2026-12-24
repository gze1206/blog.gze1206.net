import { describe, expect, it, vi } from 'vitest';
import { createGoogleAccessTokenProvider } from './googleAccessToken.js';

const config = {
  clientId: 'example.apps.googleusercontent.com',
  clientSecret: 'example-secret',
  refreshToken: 'example-refresh',
  subject: 'verified-subject',
};

function withIdentity(fetch: (url: string, init?: RequestInit) => Promise<Response>) {
  return (url: string, init?: RequestInit) =>
    url === 'https://openidconnect.googleapis.com/v1/userinfo'
      ? Promise.resolve(Response.json({ sub: 'verified-subject' }))
      : fetch(url, init);
}
describe('GH-208 AC-2 Google access token refresh', () => {
  it('refreshes against the fixed Google endpoint and caches a valid access token', async () => {
    const fetch = vi.fn(
      async (_url: string, _init?: RequestInit) =>
        new Response(
          JSON.stringify({
            access_token: 'synthetic-access',
            token_type: 'Bearer',
            expires_in: 3600,
          }),
          { status: 200 },
        ),
    );
    const provider = createGoogleAccessTokenProvider(config, {
      fetch: withIdentity(fetch),
      now: () => 1000,
    });
    expect(await provider()).toBe('synthetic-access');
    expect(await provider()).toBe('synthetic-access');
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0]?.[0]).toBe('https://oauth2.googleapis.com/token');
  });

  it('accepts the calendar scope alongside the identity scope', async () => {
    const fetch = vi.fn(
      async (_url: string, _init?: RequestInit) =>
        new Response(
          JSON.stringify({
            access_token: 'synthetic-access',
            token_type: 'Bearer',
            expires_in: 3600,
            scope: 'openid https://www.googleapis.com/auth/calendar.app.created',
          }),
          { status: 200 },
        ),
    );
    const provider = createGoogleAccessTokenProvider(config, {
      fetch: withIdentity(fetch),
      now: () => 1000,
    });
    expect(await provider()).toBe('synthetic-access');
  });
  it('refreshes again when the cached token nears expiry', async () => {
    let now = 1_000;
    const fetch = vi.fn(
      async (_url: string, _init?: RequestInit) =>
        new Response(
          JSON.stringify({
            access_token: 'synthetic-access',
            token_type: 'Bearer',
            expires_in: 120,
          }),
          { status: 200 },
        ),
    );
    const provider = createGoogleAccessTokenProvider(config, {
      fetch: withIdentity(fetch),
      now: () => now,
    });
    await provider();
    now += 60_000;
    await provider();
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('rejects unrelated permissions without returning provider details', async () => {
    const fetch = vi.fn(
      async (_url: string, _init?: RequestInit) =>
        new Response(
          JSON.stringify({
            access_token: 'synthetic-access',
            token_type: 'Bearer',
            expires_in: 3600,
            scope:
              'https://www.googleapis.com/auth/calendar.app.created https://www.googleapis.com/auth/drive',
          }),
          { status: 200 },
        ),
    );
    const provider = createGoogleAccessTokenProvider(config, {
      fetch: withIdentity(fetch),
      now: () => 1000,
    });
    await expect(provider()).rejects.toThrow('Google token refresh failed');
  });
  it('settles when an injected transport ignores cancellation', async () => {
    vi.useFakeTimers();
    try {
      const fetch = vi.fn(
        async (_url: string, _init?: RequestInit): Promise<Response> => new Promise(() => {}),
      );
      const provider = createGoogleAccessTokenProvider(config, {
        fetch: withIdentity(fetch),
        now: () => 1000,
      });
      const result = expect(provider()).rejects.toThrow('Google token refresh failed');
      await vi.advanceTimersByTimeAsync(30_001);
      await result;
    } finally {
      vi.useRealTimers();
    }
  });
  it('ignores a late response from an expired refresh attempt', async () => {
    vi.useFakeTimers();
    try {
      let release: ((response: Response) => void) | undefined;
      const fetch = vi
        .fn<(_url: string, _init?: RequestInit) => Promise<Response>>()
        .mockImplementationOnce(
          () =>
            new Promise((resolve) => {
              release = resolve;
            }),
        )
        .mockResolvedValueOnce(
          Response.json({ access_token: 'new-token', token_type: 'Bearer', expires_in: 3600 }),
        );
      const provider = createGoogleAccessTokenProvider(config, {
        fetch: withIdentity(fetch),
        now: () => 1000,
      });
      const expired = expect(provider()).rejects.toThrow('Google token refresh failed');
      await vi.advanceTimersByTimeAsync(30_001);
      await expired;
      expect(await provider()).toBe('new-token');
      release?.(
        Response.json({ access_token: 'old-token', token_type: 'Bearer', expires_in: 3600 }),
      );
      await vi.advanceTimersByTimeAsync(1);
      expect(await provider()).toBe('new-token');
      expect(fetch).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('times out while an incomplete response body is stalled', async () => {
    vi.useFakeTimers();
    try {
      const fetch = vi.fn(
        async (_url: string, _init?: RequestInit) =>
          new Response(new ReadableStream({ start() {} })),
      );
      const provider = createGoogleAccessTokenProvider(config, {
        fetch: withIdentity(fetch),
        now: () => 1000,
      });
      const result = expect(provider()).rejects.toThrow('Google token refresh failed');
      await vi.advanceTimersByTimeAsync(30_001);
      await result;
    } finally {
      vi.useRealTimers();
    }
  });
  it('does not expose credentials or accept an invalid token response', async () => {
    const fetch = vi.fn(
      async (_url: string, _init?: RequestInit) =>
        new Response(
          JSON.stringify({
            access_token: 'synthetic-access',
            token_type: 'wrong',
            expires_in: 3600,
          }),
          { status: 200 },
        ),
    );
    const provider = createGoogleAccessTokenProvider(config, {
      fetch: withIdentity(fetch),
      now: () => 1000,
    });
    await expect(provider()).rejects.toThrow('Google token refresh failed');
  });
});

it('GH-208 AC-2 rejects a refreshed token belonging to a different Google account', async () => {
  const fetch = vi.fn(async (url: string, _init?: RequestInit) =>
    url === 'https://oauth2.googleapis.com/token'
      ? Response.json({ access_token: 'synthetic-access', token_type: 'Bearer', expires_in: 3600 })
      : Response.json({ sub: 'other-subject' }),
  );
  const provider = createGoogleAccessTokenProvider(
    { ...config, subject: 'verified-subject' },
    { fetch, now: () => 1000 },
  );
  await expect(provider()).rejects.toThrow('Google token refresh failed');
});

it('GH-208 AC-2 checks refreshed identity at the fixed userinfo endpoint', async () => {
  const calls: Array<{ url: string; init: RequestInit | undefined }> = [];
  const fetch = async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    return url === 'https://oauth2.googleapis.com/token'
      ? Response.json({ access_token: 'synthetic-access', token_type: 'Bearer', expires_in: 3600 })
      : Response.json({ sub: 'verified-subject' });
  };
  expect(await createGoogleAccessTokenProvider(config, { fetch, now: () => 1000 })()).toBe(
    'synthetic-access',
  );
  expect(calls.map((call) => call.url)).toEqual([
    'https://oauth2.googleapis.com/token',
    'https://openidconnect.googleapis.com/v1/userinfo',
  ]);
  expect(new Headers(calls[1]?.init?.headers).get('authorization')).toBe('Bearer synthetic-access');
  expect(calls[1]?.init?.redirect).toBe('error');
});
