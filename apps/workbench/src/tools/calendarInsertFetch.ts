import https from 'node:https';
import type { createEventLedger } from './calendarEventLedger.js';

/** Internal receipt-bound transport. The optional transport is for synthetic tests only. */
export function createCalendarInsertFetch(
  calendarId: string,
  underlying: typeof fetch = secureFetch,
  ledger?: Awaited<ReturnType<typeof createEventLedger>>,
): typeof fetch {
  if (
    !/^[A-Za-z0-9._@-]{1,320}$/u.test(calendarId) ||
    ['primary', '.', '..'].includes(calendarId.toLowerCase())
  )
    throw new Error('insert rejected');
  const endpoint = `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events`;
  const versions = new Map<string, string | null>();
  let busy = false;
  return async (source, init = {}) => {
    if (busy) throw new Error('insert request failed');
    busy = true;
    try {
      const method = init.method;
      const authorization = new Headers(init.headers).get('authorization');
      if (
        !authorization ||
        !/^Bearer [\x21-\x7e]+$/u.test(authorization) ||
        init.redirect !== 'error'
      )
        throw new Error();
      let id: string;
      let body: string | undefined;
      let version: string | undefined;
      if (method === 'POST' && source === endpoint && typeof init.body === 'string') {
        const parsed: unknown = JSON.parse(init.body);
        if (
          !parsed ||
          typeof parsed !== 'object' ||
          Array.isArray(parsed) ||
          !('id' in parsed) ||
          typeof parsed.id !== 'string' ||
          !/^[a-f0-9]{32}$/u.test(parsed.id) ||
          versions.has(parsed.id)
        )
          throw new Error();
        id = parsed.id;
        body = init.body;
      } else if (
        (method === 'PATCH' || method === 'DELETE') &&
        typeof source === 'string' &&
        source.startsWith(`${endpoint}/`)
      ) {
        id = source.slice(endpoint.length + 1);
        const current = versions.get(id);
        if (!/^[a-f0-9]{32}$/u.test(id) || !current) throw new Error();
        version = current;
        if (method === 'PATCH') {
          if (typeof init.body !== 'string') throw new Error();
          const parsed: unknown = JSON.parse(init.body);
          if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || 'id' in parsed)
            throw new Error();
          body = init.body;
        } else if (init.body != null) throw new Error();
      } else throw new Error();
      // Mark uncertain before network I/O: ambiguous writes cannot be retried.
      versions.set(id, null);
      await ledger?.append({
        id,
        status: method === 'POST' ? 'reserved' : 'uncertain',
        ...(version ? { etag: version } : {}),
      });
      const result = await underlying(source, {
        method,
        redirect: 'error',
        headers: {
          authorization,
          'content-type': 'application/json',
          ...(version ? { 'if-match': version } : {}),
        },
        ...(body === undefined ? {} : { body }),
        ...(init.signal ? { signal: init.signal } : {}),
      });
      if (!result.ok || result.redirected || (result.url && result.url !== source))
        throw new Error();
      if (method !== 'DELETE') {
        const bytes = await result.arrayBuffer();
        if (bytes.byteLength > 131072) throw new Error();
        const data: unknown = JSON.parse(new TextDecoder().decode(bytes));
        if (
          !data ||
          typeof data !== 'object' ||
          !('id' in data) ||
          data.id !== id ||
          !('etag' in data) ||
          typeof data.etag !== 'string' ||
          !/^"[\x21\x23-\x7e]+"$/u.test(data.etag)
        )
          throw new Error();
        await ledger?.append({ id, status: 'confirmed', etag: data.etag });
        versions.set(id, data.etag);
      } else await ledger?.append({ id, status: 'removed' });
      return new Response(null, { status: 200 });
    } catch {
      throw new Error('insert request failed');
    } finally {
      busy = false;
    }
  };
}

const secureFetch: typeof fetch = async (source, init = {}) => {
  const url = String(source);
  return new Promise<Response>((resolve, reject) => {
    let done = false;
    let size = 0;
    const chunks: Buffer[] = [];
    const finish = (ok: boolean) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      init.signal?.removeEventListener('abort', abort);
      if (ok) resolve(new Response(Buffer.concat(chunks), { status: 200 }));
      else {
        req.destroy();
        reject(new Error('insert request failed'));
      }
    };
    const req = https.request(
      url,
      {
        method: init.method,
        headers: Object.fromEntries(new Headers(init.headers)),
        rejectUnauthorized: true,
      },
      (res) => {
        if (!res.statusCode || res.statusCode < 200 || res.statusCode >= 300) {
          res.destroy();
          finish(false);
          return;
        }
        res.on('data', (chunk: Buffer) => {
          size += chunk.length;
          if (size > 131072) {
            res.destroy();
            finish(false);
          } else chunks.push(chunk);
        });
        res.on('error', () => finish(false));
        res.on('aborted', () => finish(false));
        res.on('end', () => finish(true));
      },
    );
    const abort = () => finish(false);
    const timer = setTimeout(abort, 120000);
    req.on('error', abort);
    if (init.signal?.aborted) {
      abort();
      return;
    }
    init.signal?.addEventListener('abort', abort, { once: true });
    req.end(typeof init.body === 'string' ? init.body : undefined);
  });
};
