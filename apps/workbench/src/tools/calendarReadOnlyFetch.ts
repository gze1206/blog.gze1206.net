import https from 'node:https';

const TOKEN = 'https://oauth2.googleapis.com/token';
const KEYS = 'https://www.googleapis.com/oauth2/v3/certs';

/** Fixed Google endpoints only; certificate validation and hard body/deadline limits cannot be disabled. */
export function createReadOnlyGoogleFetch(calendarId: string): typeof fetch {
  if (
    !/^[A-Za-z0-9._@-]{1,320}$/u.test(calendarId) ||
    ['primary', '.', '..'].includes(calendarId.toLowerCase())
  )
    throw new Error('endpoint rejected');
  const events = `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events`;
  return async (source, init = {}) => {
    const url =
      typeof source === 'string' ? source : source instanceof URL ? source.toString() : '';
    const method = init.method ?? 'GET';
    const eventRequest = url === events || url.startsWith(`${events}?`);
    if (
      !(
        (url === TOKEN && method === 'POST') ||
        (url === KEYS && method === 'GET') ||
        (eventRequest && method === 'GET')
      ) ||
      init.redirect !== 'error'
    )
      throw new Error('endpoint rejected');
    const headers: Record<string, string> = { accept: 'application/json' };
    let body: string | undefined;
    if (url === TOKEN) {
      if (!(init.body instanceof URLSearchParams)) throw new Error('request rejected');
      body = init.body.toString();
      headers['content-type'] = 'application/x-www-form-urlencoded';
    } else if (eventRequest) {
      const authorization = new Headers(init.headers).get('authorization');
      if (!authorization || !/^Bearer [\x21-\x7e]+$/u.test(authorization))
        throw new Error('request rejected');
      headers.authorization = authorization;
    }
    return new Promise<Response>((resolve, reject) => {
      let done = false;
      let timer: ReturnType<typeof setTimeout>;
      let req: ReturnType<typeof https.request>;
      const fail = () => {
        if (!done) {
          done = true;
          clearTimeout(timer);
          req?.destroy();
          reject(new Error('read-only request failed'));
        }
      };
      try {
        req = https.request(url, { method, headers, rejectUnauthorized: true }, (res) => {
          if (!res.statusCode || res.statusCode < 200 || res.statusCode >= 300) {
            res.destroy();
            fail();
            return;
          }
          const chunks: Buffer[] = [];
          let size = 0;
          res.on('error', fail);
          res.on('aborted', fail);
          res.on('data', (chunk: Buffer) => {
            size += chunk.length;
            if (size > 131072) {
              res.destroy();
              fail();
            } else chunks.push(chunk);
          });
          res.on('end', () => {
            if (!done) {
              done = true;
              clearTimeout(timer);
              resolve(new Response(Buffer.concat(chunks), { status: res.statusCode ?? 500 }));
            }
          });
        });
        req.on('error', fail);
        if (init.signal?.aborted) {
          fail();
          return;
        }
        init.signal?.addEventListener('abort', fail, { once: true });
        timer = setTimeout(fail, 120000);
        req.end(body);
      } catch {
        fail();
      }
    });
  };
}
