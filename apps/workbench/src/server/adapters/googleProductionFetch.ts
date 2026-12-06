type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

/** The calendar ID must come from a verified app-created receipt. */
export function createProductionCalendarFetch(calendarId: string, transport: Fetch): Fetch {
  if (
    !/^[A-Za-z0-9._@-]{1,320}$/u.test(calendarId) ||
    ['primary', '.', '..'].includes(calendarId.toLowerCase())
  )
    throw new Error('Google transport rejected');
  const base = `/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events`;
  return async (address, init = {}) => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const url = new URL(address);
      if (url.origin !== 'https://www.googleapis.com' || url.username || url.password || url.hash)
        throw new Error();
      const method = init.method ?? 'GET';
      const suffix = url.pathname.startsWith(`${base}/`) ? url.pathname.slice(base.length + 1) : '';
      const collection = url.pathname === base;
      const item = /^[A-Za-z0-9_-]{1,1024}$/u.test(suffix) && url.pathname === `${base}/${suffix}`;
      const params = [...url.searchParams.keys()];
      if (new Set(params).size !== params.length) throw new Error();
      if (method === 'GET' && collection) {
        if (
          params.some(
            (key) => !['showDeleted', 'singleEvents', 'syncToken', 'pageToken'].includes(key),
          ) ||
          url.searchParams.get('showDeleted') !== 'true' ||
          url.searchParams.get('singleEvents') !== 'false'
        )
          throw new Error();
        for (const key of ['syncToken', 'pageToken']) {
          const value = url.searchParams.get(key);
          if (value !== null && (value.length === 0 || value.length > 8192)) throw new Error();
        }
      } else if (method === 'GET' && item) {
        if (params.length) throw new Error();
      } else if (
        (method === 'POST' && collection) ||
        ((method === 'PATCH' || method === 'DELETE') && item)
      ) {
        if (params.length !== 1 || url.searchParams.get('sendUpdates') !== 'none')
          throw new Error();
      } else throw new Error();
      const headers = new Headers(init.headers);
      const authorization = headers.get('authorization');
      if (!authorization || !/^Bearer [\x21-\x7e]{1,8192}$/u.test(authorization)) throw new Error();
      const version = headers.get('if-match');
      if (
        (method === 'PATCH' || method === 'DELETE') &&
        (!version || !/^"[\x21\x23-\x7e]+"$/u.test(version))
      )
        throw new Error();
      if (
        (method === 'POST' || method === 'PATCH') &&
        (typeof init.body !== 'string' || Buffer.byteLength(init.body) > 1_048_576)
      )
        throw new Error();
      if ((method === 'GET' || method === 'DELETE') && init.body != null) throw new Error();
      const selected = new Headers({ authorization });
      if (version) selected.set('if-match', version);
      if (method === 'POST' || method === 'PATCH') selected.set('content-type', 'application/json');
      const operation = (async () => {
        const response = await transport(url.toString(), {
          method,
          headers: selected,
          redirect: 'error',
          cache: 'no-store',
          signal: controller.signal,
          ...(method === 'POST' || method === 'PATCH' ? { body: init.body } : {}),
        });
        const chunks: Uint8Array[] = [];
        let size = 0;
        if (response.body) {
          const reader = response.body.getReader();
          for (;;) {
            const part = await reader.read();
            if (part.done) break;
            size += part.value.byteLength;
            if (size > 1_048_576) {
              void reader.cancel().catch(() => undefined);
              throw new Error();
            }
            chunks.push(part.value);
          }
        }
        if (controller.signal.aborted) throw new Error();
        const data = new Uint8Array(size);
        let offset = 0;
        for (const chunk of chunks) {
          data.set(chunk, offset);
          offset += chunk.byteLength;
        }
        const outputHeaders = new Headers();
        for (const key of ['content-type', 'retry-after']) {
          const value = response.headers.get(key);
          if (value !== null) outputHeaders.set(key, value);
        }
        return new Response([204, 205, 304].includes(response.status) ? null : data, {
          status: response.status,
          headers: outputHeaders,
        });
      })();
      const deadline = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          controller.abort();
          reject(new Error());
        }, 30_000);
      });
      return await Promise.race([operation, deadline]);
    } catch {
      throw new Error('Google transport rejected');
    } finally {
      if (timer) clearTimeout(timer);
      controller.abort();
    }
  };
}
