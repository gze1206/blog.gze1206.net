import { createHash, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { GOOGLE_CALENDAR_SCOPE } from '../server/adapters/googleCalendarHttp.js';

const AUTH_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token';

type Options = {
  clientId: string;
  timeoutMs: number;
  openBrowser: (url: string) => Promise<void>;
  exchange: (endpoint: string, body: URLSearchParams) => Promise<unknown>;
};

/** Offline experiment: callers must supply both effects; no network transport is provided. */
export async function authorizeTestCalendar(options: Options): Promise<string> {
  if (
    !/^[a-zA-Z0-9-]+\.apps\.googleusercontent\.com$/u.test(options.clientId) ||
    !Number.isInteger(options.timeoutMs) ||
    options.timeoutMs < 1 ||
    options.timeoutMs > 300_000 ||
    typeof options.openBrowser !== 'function' ||
    typeof options.exchange !== 'function'
  ) {
    throw new Error('invalid OAuth configuration');
  }
  const state = randomBytes(32).toString('base64url');
  const verifier = randomBytes(32).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  const server = createServer();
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
      scope: GOOGLE_CALENDAR_SCOPE,
      state,
      code_challenge: challenge,
      code_challenge_method: 'S256',
    }).toString();
    const code = await new Promise<string>((resolve, reject) => {
      let settled = false;
      const fail = () => {
        if (!settled) {
          settled = true;
          reject(new Error('OAuth authorization failed'));
        }
      };
      timer = setTimeout(fail, options.timeoutMs);
      server.on('error', fail);
      server.on('request', (request, response) => {
        if (settled) {
          response.writeHead(400).end();
          return;
        }
        const url = new URL(request.url ?? '/', redirect);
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
        resolve(url.searchParams.get('code') ?? '');
      });
      void Promise.resolve()
        .then(() => options.openBrowser(authorization.toString()))
        .catch(fail);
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
    try {
      result = await options.exchange(TOKEN_ENDPOINT, body);
    } catch {
      throw new Error('OAuth exchange failed');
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
      throw new Error('OAuth exchange failed');
    return result.access_token;
  } finally {
    if (timer) clearTimeout(timer);
    server.close();
  }
}
