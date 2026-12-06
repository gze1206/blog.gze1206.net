type Options = {
  clientId: string;
  expectedSubject: string;
  timeoutMs: number;
  openBrowser: (url: string) => Promise<void>;
  fetch: typeof fetch;
};
export async function createTestSession(_options: Options): Promise<{ calendarId: string }> {
  throw new Error('not implemented');
}
