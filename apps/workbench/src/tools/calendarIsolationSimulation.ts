type Grant = { accessToken: string; idToken: string; nonce: string; scopes: readonly string[] };
type Options = {
  grant: Grant;
  expectedSubject: string;
  verify: (grant: Grant) => Promise<{ subject: string; nonce: string }>;
  insert: (token: string) => Promise<{ id: string }>;
  event: (token: string, id: string) => Promise<unknown>;
};
export async function createSimulatedSession(options: Options) {
  const calendar = await options.insert(options.grant.accessToken);
  return { requestEvent: () => options.event(options.grant.accessToken, calendar.id) };
}
