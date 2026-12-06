/** Normalize only listed tombstones backed by a confirmed conditional deletion in this run. */
export function createInboundEvidenceFetch(
  baseFetch: typeof fetch,
  calendarId: string,
  hasDeleteProof: (id: string) => Promise<boolean>,
): typeof fetch {
  const endpoint = `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events`;
  const candidates = new Set<string>();
  return async (source, init) => {
    const url =
      typeof source === 'string' ? source : source instanceof URL ? source.toString() : '';
    const response = await baseFetch(source, init);
    if (url === endpoint || url.startsWith(`${endpoint}?`)) {
      if (!response.ok) return response;
      const body: unknown = await response.json();
      if (!body || typeof body !== 'object' || !('items' in body) || !Array.isArray(body.items))
        throw new Error('inbound response rejected');
      const items = await Promise.all(
        body.items.map(async (item: unknown) => {
          if (
            !item ||
            typeof item !== 'object' ||
            Array.isArray(item) ||
            !('id' in item) ||
            typeof item.id !== 'string'
          )
            return item;
          const fields = item as Record<string, unknown>;
          const minimal = Object.keys(fields).length === 1;
          if ((minimal || fields.status === 'cancelled') && (await hasDeleteProof(item.id))) {
            candidates.add(item.id);
            if (minimal) return { id: item.id, status: 'cancelled' };
          }
          return item;
        }),
      );
      return Response.json({ ...body, items });
    }
    if ((response.status === 404 || response.status === 410) && url.startsWith(`${endpoint}/`)) {
      const id = url.slice(endpoint.length + 1);
      if (candidates.has(id) && (await hasDeleteProof(id)))
        return Response.json({ id, status: 'cancelled' });
    }
    return response;
  };
}
