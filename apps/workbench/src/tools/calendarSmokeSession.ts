import type { GoogleCalendarHttp } from '../server/adapters/googleCalendarHttp.js';
type Input = {
  home: string;
  repo: string;
  subjectFile: string;
  clientId: string;
  project: string;
  email: string;
  openBrowser: (url: string) => Promise<void>;
  fetch: typeof fetch;
};
export async function createSmokeSession(_input: Input): Promise<GoogleCalendarHttp> {
  throw new Error('not implemented');
}
