import { GOOGLE_CALENDAR_SCOPE } from './googleCalendarHttp.js';

interface Credentials {
  readonly clientId: string;
  readonly clientSecret: string;
  readonly refreshToken: string;
  readonly subject: string;
}
type Fetch = (url: string, init?: RequestInit) => Promise<Response>;
interface Dependencies {
  readonly fetch: Fetch;
  readonly now: () => number;
}

async function readLimitedJson(response: Response): Promise<unknown> {
  if (!response.ok || !response.body) throw new Error();
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  for (;;) {
    const part = await reader.read();
    if (part.done) break;
    length += part.value.byteLength;
    if (length > 16_384) {
      void reader.cancel().catch(() => undefined);
      throw new Error();
    }
    chunks.push(part.value);
  }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) as unknown;
}
/** Refreshes only against Google's token endpoint. Tokens never appear in errors. */
export function createGoogleAccessTokenProvider(credentials: Credentials, deps: Dependencies) {
  let cached: { token: string; expires: number } | undefined;
  let inFlight: Promise<string> | undefined;
  return async (): Promise<string> => {
    if (cached && deps.now() < cached.expires) return cached.token;
    if (inFlight) return inFlight;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const operation = (async () => {
      try {
        const body = new URLSearchParams({
          client_id: credentials.clientId,
          client_secret: credentials.clientSecret,
          refresh_token: credentials.refreshToken,
          grant_type: 'refresh_token',
        });
        const response = await deps.fetch('https://oauth2.googleapis.com/token', {
          method: 'POST',
          redirect: 'error',
          headers: { 'content-type': 'application/x-www-form-urlencoded' },
          body,
          signal: controller.signal,
        });
        const value = await readLimitedJson(response);
        if (!value || typeof value !== 'object') throw new Error();
        const token = value as Record<string, unknown>;
        if (
          typeof token.access_token !== 'string' ||
          !/^[\x21-\x7e]{1,8192}$/u.test(token.access_token) ||
          token.token_type !== 'Bearer' ||
          typeof token.expires_in !== 'number' ||
          !Number.isInteger(token.expires_in) ||
          token.expires_in < 61 ||
          token.expires_in > 86_400 ||
          (token.scope !== undefined &&
            (typeof token.scope !== 'string' ||
              !token.scope.split(' ').includes(GOOGLE_CALENDAR_SCOPE) ||
              token.scope
                .split(' ')
                .some(
                  (scope) =>
                    ![
                      GOOGLE_CALENDAR_SCOPE,
                      'openid',
                      'email',
                      'https://www.googleapis.com/auth/userinfo.email',
                    ].includes(scope),
                )))
        )
          throw new Error();
        if (controller.signal.aborted) throw new Error();
        const userInfo = await deps.fetch('https://openidconnect.googleapis.com/v1/userinfo', {
          method: 'GET',
          redirect: 'error',
          headers: { authorization: `Bearer ${token.access_token}` },
          signal: controller.signal,
        });
        const identity = await readLimitedJson(userInfo);
        if (
          !identity ||
          typeof identity !== 'object' ||
          !('sub' in identity) ||
          identity.sub !== credentials.subject
        )
          throw new Error();
        if (controller.signal.aborted) throw new Error();
        cached = {
          token: token.access_token,
          expires: deps.now() + (token.expires_in - 60) * 1000,
        };
        return cached.token;
      } catch {
        throw new Error('Google token refresh failed');
      }
    })();
    const deadline = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        reject(new Error('Google token refresh failed'));
      }, 30_000);
    });
    inFlight = Promise.race([operation, deadline]);
    try {
      return await inFlight;
    } finally {
      if (timer) clearTimeout(timer);
      controller.abort();
      inFlight = undefined;
    }
  };
}
