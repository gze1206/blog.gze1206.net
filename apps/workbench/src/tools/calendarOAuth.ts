import { createHash, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { GOOGLE_CALENDAR_SCOPE } from '../server/adapters/googleCalendarHttp.js';

const AUTH_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token';

export class OAuthStageError extends Error {
  constructor(
    readonly code:
      | 'BROWSER_OPEN_FAILED'
      | 'CALLBACK_TIMEOUT'
      | 'CALLBACK_REJECTED'
      | 'EXCHANGE_FAILED'
      | 'EXCHANGE_TIMEOUT'
      | 'IDENTITY_VERIFICATION_FAILED',
  ) {
    super(code);
  }
}

type Options = {
  clientId: string;
  timeoutMs: number;
  exchangeTimeoutMs?: number;
  openBrowser: (url: string) => Promise<void>;
  onReady?: () => void;
  identityOnly?: boolean;
  offlineAccess?: boolean;
  verifyExchange?: (result: unknown, nonce: string) => Promise<string>;
  exchange: (endpoint: string, body: URLSearchParams, signal: AbortSignal) => Promise<unknown>;
};

/** Offline experiment: callers must supply both effects; no network transport is provided. */
export async function authorizeTestCalendar(options: Options): Promise<string> {
  if (
    !/^[a-zA-Z0-9-]+\.apps\.googleusercontent\.com$/u.test(options.clientId) ||
    !Number.isInteger(options.timeoutMs) ||
    options.timeoutMs < 1 ||
    options.timeoutMs > 600_000 ||
    (options.exchangeTimeoutMs !== undefined &&
      (!Number.isInteger(options.exchangeTimeoutMs) ||
        options.exchangeTimeoutMs < 1 ||
        options.exchangeTimeoutMs > 300_000)) ||
    typeof options.openBrowser !== 'function' ||
    typeof options.exchange !== 'function' ||
    (options.identityOnly === true && typeof options.verifyExchange !== 'function') ||
    (options.offlineAccess === true &&
      (options.identityOnly === true || typeof options.verifyExchange !== 'function'))
  ) {
    throw new Error('invalid OAuth configuration');
  }
  const state = randomBytes(32).toString('base64url');
  const nonce = randomBytes(32).toString('base64url');
  const verifier = randomBytes(32).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  const server = createServer();
  server.on('upgrade', (_request, socket) => socket.destroy());
  server.on('connect', (_request, socket) => socket.destroy());
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', () => resolve());
    });
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('listener unavailable');
    const redirect = `http://127.0.0.1:${address.port}/callback`;
    const authorization = new URL(AUTH_ENDPOINT);
    authorization.search = new URLSearchParams({
      client_id: options.clientId,
      redirect_uri: redirect,
      response_type: 'code',
      scope: options.identityOnly
        ? 'openid email'
        : options.verifyExchange
          ? `openid ${GOOGLE_CALENDAR_SCOPE}`
          : GOOGLE_CALENDAR_SCOPE,
      ...(options.verifyExchange ? { nonce } : {}),
      ...(options.offlineAccess ? { access_type: 'offline', prompt: 'consent' } : {}),
      state,
      code_challenge: challenge,
      code_challenge_method: 'S256',
    }).toString();
    const code = await new Promise<string>((resolve, reject) => {
      let settled = false;
      const fail = (code: OAuthStageError['code'] = 'CALLBACK_REJECTED') => {
        if (!settled) {
          settled = true;
          reject(new OAuthStageError(code));
        }
      };
      timer = setTimeout(() => fail('CALLBACK_TIMEOUT'), options.timeoutMs);
      server.on('error', () => fail());
      server.on('request', (request, response) => {
        if (settled) {
          response.writeHead(400).end();
          return;
        }
        const target = request.url ?? '';
        if (!/^\/callback(?:\?|$)/u.test(target) || /%(?![\da-fA-F]{2})/u.test(target)) {
          response.writeHead(400).end('Authorization failed.');
          fail();
          return;
        }
        let url: URL;
        try {
          url = new URL(target, redirect);
        } catch {
          response.writeHead(400).end('Authorization failed.');
          fail();
          return;
        }
        if (
          request.method !== 'GET' ||
          url.pathname !== '/callback' ||
          url.searchParams.getAll('state').length !== 1 ||
          url.searchParams.get('state') !== state ||
          url.searchParams.getAll('code').length !== 1 ||
          url.searchParams.has('error') ||
          !url.searchParams.get('code')
        ) {
          response.writeHead(400).end('Authorization failed.');
          fail();
          return;
        }
        settled = true;
        response
          .writeHead(200, { 'content-type': 'text/plain', 'cache-control': 'no-store' })
          .end('You may close this window.');
        response.on('finish', () => resolve(url.searchParams.get('code') ?? ''));
      });
      void Promise.resolve()
        .then(() => options.openBrowser(authorization.toString()))
        .then(() => {
          if (!settled && server.listening) options.onReady?.();
        })
        .catch(() => fail('BROWSER_OPEN_FAILED'));
    });
    if (timer) clearTimeout(timer);
    const body = new URLSearchParams({
      client_id: options.clientId,
      code,
      code_verifier: verifier,
      grant_type: 'authorization_code',
      redirect_uri: redirect,
    });
    let result: unknown;
    const controller = new AbortController();
    let timedOut = false;
    try {
      result = await Promise.race([
        Promise.resolve().then(() => options.exchange(TOKEN_ENDPOINT, body, controller.signal)),
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => {
              timedOut = true;
              controller.abort();
              reject(new Error('OAuth exchange failed'));
            },
            options.exchangeTimeoutMs ?? Math.min(options.timeoutMs, 300_000),
          );
        }),
      ]);
    } catch {
      throw new OAuthStageError(timedOut ? 'EXCHANGE_TIMEOUT' : 'EXCHANGE_FAILED');
    } finally {
      if (timer) clearTimeout(timer);
      controller.abort();
    }
    if (options.verifyExchange) {
      try {
        return await options.verifyExchange(result, nonce);
      } catch {
        throw new OAuthStageError('IDENTITY_VERIFICATION_FAILED');
      }
    }
    if (
      !result ||
      typeof result !== 'object' ||
      !('access_token' in result) ||
      typeof result.access_token !== 'string' ||
      !/^[\x21-\x7e]+$/u.test(result.access_token) ||
      !('token_type' in result) ||
      result.token_type !== 'Bearer'
    )
      throw new OAuthStageError('EXCHANGE_FAILED');
    return result.access_token;
  } finally {
    if (timer) clearTimeout(timer);
    server.close();
    server.closeAllConnections();
  }
}
