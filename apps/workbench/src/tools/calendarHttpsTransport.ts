import https from 'node:https';
import type { JSONWebKeySet } from 'jose';
import { verifyIsolatedExchange } from './calendarOidc.js';
import { verifyTestIdentity } from './calendarIdentity.js';

const TOKEN = 'https://oauth2.googleapis.com/token';
const KEYS = 'https://www.googleapis.com/oauth2/v3/certs';
const CALENDARS = 'https://www.googleapis.com/calendar/v3/calendars';
type Options = {
  clientId: string;
  allowedSubjects: readonly string[];
  timeoutMs: number;
  maxBytes: number;
};

/** Fixed Google origins and mandatory TLS verification. */
function createGoogleHttpsTransport(options: Options, summary: string) {
  const { clientId, timeoutMs, maxBytes } = options;
  const allowed = new Set(options.allowedSubjects);
  if (
    !clientId ||
    !allowed.size ||
    [...allowed].some((subject) => !subject) ||
    !Number.isInteger(timeoutMs) ||
    timeoutMs < 1 ||
    timeoutMs > 300_000 ||
    !Number.isInteger(maxBytes) ||
    maxBytes < 1 ||
    maxBytes > 1_048_576
  )
    throw new Error('invalid transport configuration');
  let responseGrant: unknown;
  let verifiedToken: string | undefined;
  let calendarId: string | undefined;
  let tokenStarted = false;
  let insertStarted = false;
  async function request(
    url: string,
    method: 'GET' | 'POST',
    body?: string,
    token?: string,
  ): Promise<unknown> {
    return new Promise((resolve, reject) => {
      let settled = false;
      let timer: ReturnType<typeof setTimeout>;
      let req: ReturnType<typeof https.request>;
      const fail = () => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          req?.destroy();
          reject(new Error('HTTPS test transport failed'));
        }
      };
      try {
        const headers: Record<string, string> = { accept: 'application/json' };
        if (body !== undefined)
          headers['content-type'] =
            url === TOKEN ? 'application/x-www-form-urlencoded' : 'application/json';
        if (token !== undefined) headers.authorization = `Bearer ${token}`;
        req = https.request(url, { method, headers, rejectUnauthorized: true }, (res) => {
          if (!res.statusCode || res.statusCode < 200 || res.statusCode >= 300) {
            res.destroy();
            fail();
            return;
          }
          const chunks: Buffer[] = [];
          let length = 0;
          res.on('error', fail);
          res.on('aborted', fail);
          res.on('data', (chunk: Buffer) => {
            length += chunk.length;
            if (length > maxBytes) {
              res.destroy();
              fail();
              return;
            }
            chunks.push(chunk);
          });
          res.on('end', () => {
            if (settled) return;
            try {
              const value: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'));
              settled = true;
              clearTimeout(timer);
              resolve(value);
            } catch {
              fail();
            }
          });
        });
        req.on('error', fail);
        timer = setTimeout(fail, timeoutMs);
        req.end(body);
      } catch {
        fail();
      }
    });
  }
  return {
    async token(body: string): Promise<unknown> {
      if (tokenStarted || !body) throw new Error('token exchange rejected');
      tokenStarted = true;
      responseGrant = await request(TOKEN, 'POST', body);
      return structuredClone(responseGrant);
    },
    async identify(expectedEmail: string, nonce: string): Promise<string> {
      if (!responseGrant || verifiedToken) throw new Error('grant rejected');
      const keys = (await request(KEYS, 'GET')) as JSONWebKeySet;
      return verifyTestIdentity({ keys, clientId, nonce, expectedEmail, response: responseGrant });
    },
    async verify(subject: string, nonce: string): Promise<void> {
      if (!allowed.has(subject) || !responseGrant || verifiedToken)
        throw new Error('grant rejected');
      const keys = (await request(KEYS, 'GET')) as JSONWebKeySet;
      verifiedToken = await verifyIsolatedExchange({
        clientId,
        nonce,
        expectedSubject: subject,
        keys,
        exchange: async () => responseGrant,
      });
    },
    async insert(): Promise<string> {
      if (!verifiedToken || insertStarted) throw new Error('calendar request rejected');
      insertStarted = true;
      const result = await request(CALENDARS, 'POST', JSON.stringify({ summary }), verifiedToken);
      if (
        !result ||
        typeof result !== 'object' ||
        !('id' in result) ||
        typeof result.id !== 'string' ||
        !/^[A-Za-z0-9._@-]{1,320}$/u.test(result.id) ||
        ['primary', '.', '..'].includes(result.id.toLowerCase())
      )
        throw new Error('calendar creation uncertain');
      calendarId = result.id;
      return calendarId;
    },
    async list(): Promise<unknown> {
      if (!verifiedToken || !calendarId) throw new Error('calendar request rejected');
      return request(
        `${CALENDARS}/${encodeURIComponent(calendarId)}/events`,
        'GET',
        undefined,
        verifiedToken,
      );
    },
  };
}

export function createTestGoogleHttpsTransport(options: Options) {
  return createGoogleHttpsTransport(options, 'Isolated test');
}

export function createProductionGoogleHttpsTransport(options: Options) {
  return createGoogleHttpsTransport(options, 'Workbench');
}
