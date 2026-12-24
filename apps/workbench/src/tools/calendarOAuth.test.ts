import { createHash } from 'node:crypto';
import { get, request } from 'node:http';
import { connect } from 'node:net';
import { describe, expect, it, vi } from 'vitest';
import { authorizeTestCalendar } from './calendarOAuth.js';

const clientId = '123-example.apps.googleusercontent.com';
const scope = 'https://www.googleapis.com/auth/calendar.app.created';

it.each([
  [
    'BROWSER_OPEN_FAILED',
    async () => {
      throw new Error('private detail');
    },
  ],
  ['CALLBACK_TIMEOUT', async () => {}],
])('NOR-258 AC-39 reports sanitized %s', async (expected, openBrowser) => {
  await expect(
    authorizeTestCalendar({ clientId, timeoutMs: 50, openBrowser, exchange: vi.fn() }),
  ).rejects.toThrow(expected);
});

it.each(['EXCHANGE_FAILED', 'EXCHANGE_TIMEOUT', 'IDENTITY_VERIFICATION_FAILED'] as const)(
  'NOR-258 AC-39 sanitizes %s',
  async (expected) => {
    const run = authorizeTestCalendar({
      clientId,
      timeoutMs: 1000,
      exchangeTimeoutMs: 30,
      openBrowser: async (value) => {
        const url = new URL(value);
        const redirect = new URL(url.searchParams.get('redirect_uri') ?? '');
        redirect.searchParams.set('state', url.searchParams.get('state') ?? '');
        redirect.searchParams.set('code', 'synthetic');
        await callback(redirect.toString());
      },
      exchange: async () => {
        if (expected === 'EXCHANGE_TIMEOUT') return new Promise(() => {});
        if (expected === 'EXCHANGE_FAILED') throw new Error('private detail');
        return {};
      },
      verifyExchange: async () => {
        throw new Error('private detail');
      },
    });
    await expect(run).rejects.toThrow(expected);
  },
);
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

describe('NOR-258 AC-25 bounded OAuth cleanup', () => {
  it('aborts a stalled exchange and settles within the timeout', async () => {
    let signal: AbortSignal | undefined;
    const pending = authorizeTestCalendar({
      clientId,
      timeoutMs: 80,
      exchange: async (...args: unknown[]) => {
        signal = args[2] as AbortSignal;
        return new Promise(() => {});
      },
      openBrowser: async (value) => {
        const url = new URL(value);
        const redirect = new URL(url.searchParams.get('redirect_uri') ?? '');
        redirect.searchParams.set('state', url.searchParams.get('state') ?? '');
        redirect.searchParams.set('code', 'synthetic');
        await callback(redirect.toString());
      },
    });
    const outcome = await Promise.race([
      pending.then(
        () => 'resolved',
        () => 'rejected',
      ),
      new Promise<string>((r) => setTimeout(() => r('hung'), 400)),
    ]);
    expect(outcome).toBe('rejected');
    expect(signal?.aborted).toBe(true);
  });

  it('closes an idle loopback connection on timeout', async () => {
    let closed = false;
    await expect(
      authorizeTestCalendar({
        clientId,
        timeoutMs: 100,
        exchange: vi.fn(),
        openBrowser: async (value) => {
          const url = new URL(value);
          const redirect = new URL(url.searchParams.get('redirect_uri') ?? '');
          const socket = connect(Number(redirect.port), '127.0.0.1');
          socket.on('close', () => {
            closed = true;
          });
          await new Promise<void>((resolve) => socket.once('connect', resolve));
        },
      }),
    ).rejects.toThrow();
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(closed).toBe(true);
  });

  it('rejects an absolute-form callback target', async () => {
    const exchange = vi.fn();
    await expect(
      authorizeTestCalendar({
        clientId,
        timeoutMs: 1000,
        exchange,
        openBrowser: async (value) => {
          const url = new URL(value);
          const redirect = new URL(url.searchParams.get('redirect_uri') ?? '');
          const path =
            'http://example.invalid/callback?state=' +
            encodeURIComponent(url.searchParams.get('state') ?? '') +
            '&code=synthetic';
          await new Promise<void>((resolve, reject) => {
            const req = request(
              { host: '127.0.0.1', port: Number(redirect.port), path },
              (response) => {
                response.resume();
                response.on('end', resolve);
              },
            );
            req.on('error', reject);
            req.end();
          });
        },
      }),
    ).rejects.toThrow();
    expect(exchange).not.toHaveBeenCalled();
  });
  it('NOR-258 AC-32 identity mode sends only identity scope and the per-run nonce', async () => {
    let nonce = '';
    const token = await authorizeTestCalendar({
      clientId,
      timeoutMs: 1000,
      identityOnly: true,
      exchange: async () => ({ fixture: true }),
      verifyExchange: async (_result, receivedNonce) => {
        expect(receivedNonce).toBe(nonce);
        return 'fixture-subject';
      },
      openBrowser: async (value) => {
        const url = new URL(value);
        nonce = url.searchParams.get('nonce') ?? '';
        expect(nonce).not.toBe('');
        expect(url.searchParams.get('scope')).toBe('openid email');
        const redirect = new URL(url.searchParams.get('redirect_uri') ?? '');
        redirect.searchParams.set('state', url.searchParams.get('state') ?? '');
        redirect.searchParams.set('code', 'fixture-code');
        await callback(redirect.toString());
      },
    });
    expect(token).toBe('fixture-subject');
  });
});

it('does not signal ready after a delayed browser handoff outlives the callback', async () => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const ready = vi.fn();
  const result = authorizeTestCalendar({
    clientId,
    timeoutMs: 1000,
    onReady: ready,
    exchange: async () => ({ access_token: 'synthetic-token', token_type: 'Bearer' }),
    openBrowser: async (value) => {
      const url = new URL(value);
      const redirect = new URL(url.searchParams.get('redirect_uri') ?? '');
      redirect.searchParams.set('state', url.searchParams.get('state') ?? '');
      redirect.searchParams.set('code', 'synthetic-code');
      await callback(redirect.toString());
      await gate;
    },
  });
  await expect(result).resolves.toBe('synthetic-token');
  release();
  await new Promise<void>((resolve) => setImmediate(resolve));
  expect(ready).not.toHaveBeenCalled();
});

it('does not signal ready after a delayed browser handoff outlives timeout', async () => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const ready = vi.fn();
  const result = authorizeTestCalendar({
    clientId,
    timeoutMs: 20,
    onReady: ready,
    openBrowser: async () => gate,
    exchange: vi.fn(),
  });
  await expect(result).rejects.toThrow();
  release();
  await new Promise<void>((resolve) => setImmediate(resolve));
  expect(ready).not.toHaveBeenCalled();
});

it('signals ready while the listener is active after handoff', async () => {
  const ready = vi.fn();
  await expect(
    authorizeTestCalendar({
      clientId,
      timeoutMs: 20,
      onReady: ready,
      openBrowser: async () => {},
      exchange: vi.fn(),
    }),
  ).rejects.toThrow();
  expect(ready).toHaveBeenCalledTimes(1);
});

describe('timeoutMs 상한 경계', () => {
  it('600000ms는 허용해 설정 검증을 통과한다', async () => {
    await expect(
      authorizeTestCalendar({
        clientId,
        timeoutMs: 600_000,
        openBrowser: async () => {
          throw new Error('stop');
        },
        exchange: vi.fn(),
      }),
    ).rejects.toMatchObject({ code: 'BROWSER_OPEN_FAILED' });
  });

  it('600001ms는 브라우저를 열기 전에 거부한다', async () => {
    const openBrowser = vi.fn();
    await expect(
      authorizeTestCalendar({ clientId, timeoutMs: 600_001, openBrowser, exchange: vi.fn() }),
    ).rejects.toThrow('invalid OAuth configuration');
    expect(openBrowser).not.toHaveBeenCalled();
  });
});
