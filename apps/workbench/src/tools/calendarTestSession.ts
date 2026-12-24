import type { JSONWebKeySet } from 'jose';
import {
  GoogleCalendarHttp,
  GOOGLE_CALENDAR_SCOPE,
} from '../server/adapters/googleCalendarHttp.js';
import { authorizeTestCalendar } from './calendarOAuth.js';
import { verifyIsolatedExchange } from './calendarOidc.js';
import { createSimulatedSession } from './calendarIsolationSimulation.js';

const TOKEN = 'https://oauth2.googleapis.com/token';
const JWKS = 'https://www.googleapis.com/oauth2/v3/certs';
const INSERT = 'https://www.googleapis.com/calendar/v3/calendars';
type Options = {
  clientId: string;
  expectedSubject: string;
  timeoutMs: number;
  openBrowser: (url: string) => Promise<void>;
  fetch: typeof fetch;
  beforeInsert?: () => Promise<void>;
  afterInsert?: (calendarId: string) => Promise<void>;
};

/** Offline only: transport authenticity and keys are supplied by the test. */
export async function createTestSession(options: Options): Promise<GoogleCalendarHttp> {
  if (
    !Number.isInteger(options.timeoutMs) ||
    options.timeoutMs < 1 ||
    options.timeoutMs > 300_000 ||
    !options.expectedSubject ||
    typeof options.fetch !== 'function'
  )
    throw new Error('invalid session configuration');
  async function call(
    url: string,
    init: RequestInit = {},
    eventPrefix?: string,
  ): Promise<Response> {
    const allowed = [TOKEN, JWKS, INSERT];
    if (
      !allowed.includes(url) &&
      !(
        eventPrefix &&
        (url === eventPrefix ||
          url.startsWith(`${eventPrefix}?`) ||
          url.startsWith(`${eventPrefix}/`))
      )
    )
      throw new Error('invalid endpoint');
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const result = await Promise.race([
        (async () => {
          const response = await options.fetch(url, {
            ...init,
            signal: controller.signal,
            redirect: 'error',
            cache: 'no-store',
          });
          if (
            (!eventPrefix && !response.ok) ||
            response.redirected ||
            (response.url && response.url !== url)
          )
            throw new Error('invalid response');
          const bytes = await response.arrayBuffer();
          return new Response(
            response.status === 204 || response.status === 205 || response.status === 304
              ? null
              : bytes,
            {
              status: response.status,
              statusText: response.statusText,
              headers: response.headers,
            },
          );
        })(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            controller.abort();
            reject(new Error('timeout'));
          }, options.timeoutMs);
        }),
      ]);
      return result;
    } catch {
      throw new Error('test transport failed');
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
  let proofNonce = '';
  const token = await authorizeTestCalendar({
    clientId: options.clientId,
    timeoutMs: options.timeoutMs,
    openBrowser: options.openBrowser,
    exchange: async (endpoint, body) => {
      if (endpoint !== TOKEN) throw new Error('invalid endpoint');
      return (
        await call(TOKEN, {
          method: 'POST',
          headers: { 'content-type': 'application/x-www-form-urlencoded' },
          body,
        })
      ).json();
    },
    verifyExchange: async (response, nonce) => {
      const keys = (await (await call(JWKS)).json()) as JSONWebKeySet;
      const verified = await verifyIsolatedExchange({
        keys,
        nonce,
        clientId: options.clientId,
        expectedSubject: options.expectedSubject,
        exchange: async () => response,
      });
      proofNonce = nonce;
      return verified;
    },
  });
  let calendarId = '';
  await createSimulatedSession({
    grant: {
      accessToken: token,
      idToken: 'verified',
      nonce: proofNonce,
      scopes: ['openid', GOOGLE_CALENDAR_SCOPE],
    },
    expectedSubject: options.expectedSubject,
    verify: async () => ({ subject: options.expectedSubject, nonce: proofNonce }),
    insert: async (accessToken) => {
      if (options.beforeInsert) await options.beforeInsert();
      const response = await call(INSERT, {
        method: 'POST',
        headers: { authorization: `Bearer ${accessToken}`, 'content-type': 'application/json' },
        body: JSON.stringify({ summary: 'Isolated synthetic test' }),
      });
      const result: unknown = await response.json();
      if (
        !result ||
        typeof result !== 'object' ||
        !('id' in result) ||
        typeof result.id !== 'string'
      )
        throw new Error('invalid calendar');
      calendarId = result.id;
      return { id: result.id };
    },
    event: async () => undefined,
  });
  if (options.afterInsert) await options.afterInsert(calendarId);
  return new GoogleCalendarHttp({
    calendarId,
    timeZone: 'Asia/Seoul',
    accessToken: async () => token,
    fetch: async (url, init) => {
      const prefix = `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events`;
      if (!(url === prefix || url.startsWith(`${prefix}?`) || url.startsWith(`${prefix}/`)))
        throw new Error('invalid endpoint');
      return call(url, init, prefix);
    },
  });
}
