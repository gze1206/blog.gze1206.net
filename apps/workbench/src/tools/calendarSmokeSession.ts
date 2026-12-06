import type { InboundStage, PullPhase, PullReason } from './calendarInboundDiagnostics.js';
import type { JSONWebKeySet } from 'jose';
import {
  GoogleCalendarHttp,
  GOOGLE_CALENDAR_SCOPE,
} from '../server/adapters/googleCalendarHttp.js';
import { authorizeTestCalendar } from './calendarOAuth.js';
import { verifyTestIdentity } from './calendarIdentity.js';
import { readPinnedSubject } from './calendarSubjectFile.js';
import { readProvisionProfile } from './calendarSmokeReceipt.js';
import { createEventLedger, readEventLedger } from './calendarEventLedger.js';
import { createInboundEvidenceFetch } from './calendarInboundEvidenceFetch.js';
import { createCalendarInsertFetch } from './calendarInsertFetch.js';
import { createSyntheticWrites } from './calendarSyntheticWrites.js';
import { createInboundGoogleFetch } from './calendarInboundFetch.js';
import { syncGoogleInbound } from '../server/adapters/googleCalendarInbound.js';
import type { UnifiedScheduleStore } from '../server/adapters/unifiedScheduleStore.js';

type Input = {
  home: string;
  repo: string;
  subjectFile: string;
  clientId: string;
  project: string;
  email: string;
  clientSecret?: string;
  openBrowser: (url: string) => Promise<void>;
  fetch: typeof fetch;
  /** Synthetic tests only. */
  insertFetch?: typeof fetch;
  onStage?: (stage: InboundStage) => void;
  onReady?: () => void;
  onPullDiagnostic?: (phase: PullPhase, reason: PullReason, status?: number) => void;
};
type ReadOnlySession = {
  calendarId: string;
  list: (
    sync: string | null,
    page: string | null,
    signal?: AbortSignal,
  ) => ReturnType<GoogleCalendarHttp['list']>;
};
const TOKEN = 'https://oauth2.googleapis.com/token';
const KEYS = 'https://www.googleapis.com/oauth2/v3/certs';
const EMAIL = 'https://www.googleapis.com/auth/userinfo.email';

/** Synthetic-only composition: injected transport and keys are not trusted for live use. */
async function createVerifiedSession(input: Input, write: boolean) {
  const subject = await readPinnedSubject(input.subjectFile, input.repo);
  const { calendarId, profile } = await readProvisionProfile({
    home: input.home,
    repo: input.repo,
    subject,
    clientId: input.clientId,
    project: input.project,
  });
  const eventUrl = `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events`;
  async function request(
    url: string,
    init: RequestInit = {},
    externalSignal?: AbortSignal,
  ): Promise<Response> {
    if (![TOKEN, KEYS].includes(url) && !(url === eventUrl || url.startsWith(`${eventUrl}?`)))
      throw new Error('synthetic endpoint rejected');
    if (
      (url === eventUrl || url.startsWith(`${eventUrl}?`)) &&
      (init.method ?? 'GET') !== 'GET' &&
      !(write && url === eventUrl && init.method === 'POST')
    )
      throw new Error('synthetic endpoint rejected');
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        (async () => {
          const result = await input.fetch(url, {
            ...init,
            redirect: 'error',
            cache: 'no-store',
            signal: externalSignal
              ? AbortSignal.any([controller.signal, externalSignal])
              : controller.signal,
          });
          if (!result.ok || result.redirected || (result.url && result.url !== url))
            throw new Error();
          const body = await result.arrayBuffer();
          if (body.byteLength > 131072) throw new Error();
          return new Response(body, { status: result.status, headers: result.headers });
        })(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            controller.abort();
            reject(new Error());
          }, 120000);
        }),
      ]);
    } catch {
      throw new Error('synthetic request failed');
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
  const token = await authorizeTestCalendar({
    clientId: input.clientId,
    timeoutMs: write ? 600000 : 120000,
    exchangeTimeoutMs: 120000,
    ...(input.onReady ? { onReady: input.onReady } : {}),
    openBrowser: async (value) => {
      const url = new URL(value);
      if (url.origin !== 'https://accounts.google.com' || url.pathname !== '/o/oauth2/v2/auth')
        throw new Error('synthetic authorization rejected');
      url.searchParams.set('scope', `openid email ${GOOGLE_CALENDAR_SCOPE}`);
      await input.openBrowser(url.toString());
    },
    exchange: async (endpoint, body) => {
      if (endpoint !== TOKEN) throw new Error('synthetic endpoint rejected');
      if (input.clientSecret) body.set('client_secret', input.clientSecret);
      return (await request(TOKEN, { method: 'POST', body })).json();
    },
    verifyExchange: async (value, nonce) => {
      if (!value || typeof value !== 'object') throw new Error('synthetic grant rejected');
      const response = value as Record<string, unknown>;
      if (typeof response.scope !== 'string') throw new Error('synthetic grant rejected');
      const scopes = response.scope.split(' ');
      const allowed = new Set(['openid', 'email', EMAIL, GOOGLE_CALENDAR_SCOPE]);
      if (
        new Set(scopes).size !== scopes.length ||
        !scopes.includes('openid') ||
        !scopes.includes(GOOGLE_CALENDAR_SCOPE) ||
        !scopes.some((scope) => scope === 'email' || scope === EMAIL) ||
        scopes.some((scope) => !allowed.has(scope))
      )
        throw new Error('synthetic grant rejected');
      const keys = (await (await request(KEYS)).json()) as JSONWebKeySet;
      const identityScope = scopes.filter((scope) => scope !== GOOGLE_CALENDAR_SCOPE).join(' ');
      const actual = await verifyTestIdentity({
        keys,
        clientId: input.clientId,
        expectedEmail: input.email,
        nonce,
        response: { ...response, scope: identityScope },
      });
      if (actual !== subject || typeof response.access_token !== 'string')
        throw new Error('synthetic grant rejected');
      return response.access_token;
    },
  });
  input.onStage?.('LEDGER');
  const ledger = write ? await createEventLedger(profile) : undefined;
  const insertFetch = createCalendarInsertFetch(calendarId, input.insertFetch, ledger);
  const writes = createSyntheticWrites(calendarId, (url, init) =>
    insertFetch(url, {
      ...init,
      headers: {
        ...Object.fromEntries(new Headers(init?.headers)),
        authorization: `Bearer ${token}`,
      },
    }),
  );
  const confirmedInboundIds = new Set<string>();
  return {
    create: async (event: Record<string, unknown>) => {
      const id = await writes.create(event);
      confirmedInboundIds.add(id);
      return id;
    },
    update: writes.update,
    remove: writes.remove,
    evidence: writes.evidence,
    syncInbound: (
      store: UnifiedScheduleStore,
      createId: () => string,
      phase: PullPhase = 'INITIAL',
    ) => {
      const guarded = createInboundGoogleFetch(
        calendarId,
        () => new Set(confirmedInboundIds),
        (reason, status) => input.onPullDiagnostic?.(phase, reason, status),
        () => input.onPullDiagnostic?.(phase, 'UNKNOWN'),
      );
      const fetch = createInboundEvidenceFetch(guarded, calendarId, async (id) => {
        if (!ledger || !confirmedInboundIds.has(id)) return false;
        const entries = (await readEventLedger(profile, ledger.run)).filter(
          (entry) => entry.id === id,
        );
        const last = entries.at(-1);
        const previous = entries.at(-2);
        return (
          last?.status === 'removed' &&
          previous?.status === 'uncertain' &&
          typeof previous.etag === 'string'
        );
      });
      return syncGoogleInbound(
        store,
        new GoogleCalendarHttp({
          calendarId,
          accessToken: async () => token,
          timeZone: 'UTC',
          fetch,
        }),
        createId,
        (reason) => input.onPullDiagnostic?.(phase, reason),
      );
    },
    calendarId,
    list: (syncToken: string | null, pageToken: string | null, signal?: AbortSignal) => {
      const provider = new GoogleCalendarHttp({
        calendarId,
        accessToken: async () => token,
        timeZone: 'UTC',
        fetch: (url, init) => request(url, init, signal),
      });
      return provider.list(syncToken, pageToken);
    },
  };
}

/** Read-only session retains its original endpoint restrictions. */
export async function createSmokeSession(input: Input): Promise<ReadOnlySession> {
  const session = await createVerifiedSession(input, false);
  return { calendarId: session.calendarId, list: session.list };
}

/** Synthetic write session is bound to the verified receipt and grant. */
export async function createSmokeWriteSession(input: Input) {
  const session = await createVerifiedSession(input, true);
  return {
    create: session.create,
    update: session.update,
    remove: session.remove,
    evidence: session.evidence,
  };
}

/** Inbound smoke session retains the same receipt-bound grant and run-scoped write authority. */
export async function createSmokeInboundSession(input: Input) {
  const session = await createVerifiedSession(input, true);
  return {
    create: session.create,
    update: session.update,
    remove: session.remove,
    syncInbound: session.syncInbound,
  };
}
