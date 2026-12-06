import { createApp } from '../app.js';
import { ServerFileStore } from '../adapters/fileStore.js';
import { ServerJournalStore } from '../adapters/journalStore.js';
import { GoogleCalendarHttp, GOOGLE_CALENDAR_SCOPE } from '../adapters/googleCalendarHttp.js';
import { syncGoogleInbound } from '../adapters/googleCalendarInbound.js';
import { sendGoogleEvent } from '../adapters/googleCalendarOutbound.js';
import { reconcileGoogleEvent, resolveGoogleEvent } from '../adapters/googleCalendarReconcile.js';
import { UnifiedScheduleStore } from '../adapters/unifiedScheduleStore.js';

/** Synthetic proof only: this interface does not verify real Google ownership or OAuth. */
export interface TestCalendarProof {
  readonly calendarId: string;
  readonly primary: boolean;
  readonly role: string;
  readonly appCreated: boolean;
  readonly scope: string;
}
export interface TestCalendarRuntimeOptions {
  readonly root: string;
  readonly calendarId: string;
  readonly verify: () => Promise<TestCalendarProof | null>;
  readonly fetch: (url: string, init?: RequestInit) => Promise<Response>;
  readonly createId: () => string;
}

/** Test-only composition: never imported by the production entry point. */
export async function createCalendarTestRuntime(options: TestCalendarRuntimeOptions) {
  async function authorize(): Promise<void> {
    const proof = await options.verify();
    if (
      !proof ||
      !options.calendarId ||
      options.calendarId.toLowerCase() === 'primary' ||
      proof.calendarId !== options.calendarId ||
      proof.primary !== false ||
      proof.role !== 'owner' ||
      proof.appCreated !== true ||
      proof.scope !== GOOGLE_CALENDAR_SCOPE
    ) {
      throw new Error('synthetic calendar verification failed');
    }
  }
  await authorize();
  const provider = new GoogleCalendarHttp({
    calendarId: options.calendarId,
    accessToken: async () => 'synthetic-test-token',
    timeZone: 'UTC',
    fetch: options.fetch,
  });
  const schedule = new UnifiedScheduleStore(options.root);
  await schedule.migrate();
  const app = createApp(
    new ServerFileStore(options.root),
    new ServerJournalStore(options.root),
    { clock: () => new Date(), createId: options.createId },
    undefined,
    undefined,
    undefined,
    schedule,
  );
  return {
    app,
    sync: async () => {
      await authorize();
      return syncGoogleInbound(schedule, provider, options.createId);
    },
    send: async (id: string) => {
      await authorize();
      return sendGoogleEvent(schedule, provider, id);
    },
    reconcile: async (id: string) => {
      await authorize();
      return reconcileGoogleEvent(schedule, provider, id);
    },
    resolve: async (conflictId: string, choice: 'local' | 'remote') => {
      await authorize();
      return resolveGoogleEvent(schedule, provider, conflictId, choice);
    },
  };
}
