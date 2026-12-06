import { GOOGLE_CALENDAR_SCOPE } from '../server/adapters/googleCalendarHttp.js';

type Grant = {
  readonly accessToken: string;
  readonly idToken: string;
  readonly nonce: string;
  readonly scopes: readonly string[];
};
type Options = {
  grant: Grant;
  expectedSubject: string;
  verify: (grant: Grant) => Promise<{ subject: string; nonce: string }>;
  insert: (token: string) => Promise<{ id: string }>;
  event: (token: string, id: string) => Promise<unknown>;
};

/** Synthetic model only. The injected verifier and transports are not production proof. */
export async function createSimulatedSession(options: Options) {
  const grant = Object.freeze({
    ...options.grant,
    scopes: Object.freeze([...options.grant.scopes]),
  });
  if (
    !grant.accessToken ||
    !grant.idToken ||
    !grant.nonce ||
    !options.expectedSubject ||
    grant.scopes.length !== 2 ||
    new Set(grant.scopes).size !== 2 ||
    !grant.scopes.includes('openid') ||
    !grant.scopes.includes(GOOGLE_CALENDAR_SCOPE)
  )
    throw new Error('isolated session rejected');
  let identity: { subject: string; nonce: string };
  try {
    identity = await options.verify(grant);
  } catch {
    throw new Error('isolated session rejected');
  }
  if (!identity || identity.subject !== options.expectedSubject || identity.nonce !== grant.nonce)
    throw new Error('isolated session rejected');
  let calendar: { id: string };
  try {
    calendar = await options.insert(grant.accessToken);
  } catch {
    throw new Error('calendar creation uncertain');
  }
  if (
    !calendar ||
    typeof calendar.id !== 'string' ||
    !/^[A-Za-z0-9._@-]{1,320}$/u.test(calendar.id) ||
    ['primary', '.', '..'].includes(calendar.id.toLowerCase())
  )
    throw new Error('calendar creation uncertain');
  const id = calendar.id;
  return {
    requestEvent: async () => {
      try {
        return await options.event(grant.accessToken, id);
      } catch {
        throw new Error('event request failed');
      }
    },
  };
}
