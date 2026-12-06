import { GoogleCalendarHttp } from '../server/adapters/googleCalendarHttp.js';

/** This isolated slice has no network implementation or credential input. */
export async function runCalendarDryRun(args: readonly string[]): Promise<{ events: number }> {
  if (args.length !== 1 || args[0] !== '--dry-run') {
    throw new Error('explicit opt-in required');
  }
  const calendar = new GoogleCalendarHttp({
    calendarId: 'synthetic-calendar',
    timeZone: 'Asia/Seoul',
    accessToken: () => Promise.resolve('synthetic-token'),
    fetch: () =>
      Promise.resolve(
        new Response(JSON.stringify({ items: [], nextSyncToken: 'synthetic-cursor' }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      ),
  });
  const result = await calendar.list(null, null);
  return { events: result.items.length };
}
