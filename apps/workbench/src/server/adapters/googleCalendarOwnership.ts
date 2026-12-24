type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

/** Caller must obtain calendarId from the verified app-created receipt. */
export async function verifyProductionCalendar(
  calendarId: string,
  accessToken: string,
  deps: { fetch: Fetch },
): Promise<void> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    if (
      !/^[A-Za-z0-9._@-]{1,320}$/u.test(calendarId) ||
      ['primary', '.', '..'].includes(calendarId.toLowerCase()) ||
      !/^[\x21-\x7e]{1,8192}$/u.test(accessToken)
    )
      throw new Error();
    const operation = (async () => {
      const response = await deps.fetch(
        `https://www.googleapis.com/calendar/v3/users/me/calendarList/${encodeURIComponent(calendarId)}`,
        {
          method: 'GET',
          redirect: 'error',
          headers: { authorization: `Bearer ${accessToken}` },
          signal: controller.signal,
        },
      );
      if (!response.ok || !response.body) throw new Error();
      const reader = response.body.getReader();
      const chunks: Uint8Array[] = [];
      let size = 0;
      for (;;) {
        const part = await reader.read();
        if (part.done) break;
        size += part.value.byteLength;
        if (size > 65_536) {
          void reader.cancel().catch(() => undefined);
          throw new Error();
        }
        chunks.push(part.value);
      }
      const bytes = new Uint8Array(size);
      let offset = 0;
      for (const chunk of chunks) {
        bytes.set(chunk, offset);
        offset += chunk.byteLength;
      }
      const value: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
      if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error();
      const calendar = value as Record<string, unknown>;
      if (
        calendar.id !== calendarId ||
        calendar.accessRole !== 'owner' ||
        (calendar.primary !== undefined && calendar.primary !== false) ||
        (calendar.deleted !== undefined && calendar.deleted !== false) ||
        controller.signal.aborted
      )
        throw new Error();
    })();
    const deadline = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        reject(new Error());
      }, 30_000);
    });
    await Promise.race([operation, deadline]);
  } catch {
    throw new Error('Google calendar verification failed');
  } finally {
    if (timer) clearTimeout(timer);
    controller.abort();
  }
}
