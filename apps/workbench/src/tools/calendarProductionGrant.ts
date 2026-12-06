import type { JSONWebKeySet } from 'jose';
import { createGoogleCredentials } from '../server/adapters/googleCredentials.js';
import { verifyIsolatedExchange } from './calendarOidc.js';

interface Input {
  readonly keys: JSONWebKeySet;
  readonly clientId: string;
  readonly clientSecret: string;
  readonly expectedSubject: string;
  readonly nonce: string;
  readonly response: unknown;
  readonly path: string;
}

/** Caller must obtain keys and token response through authenticated Google HTTPS. */
export async function persistVerifiedGoogleGrant(input: Input): Promise<string> {
  try {
    const response: unknown = structuredClone(input.response);
    if (
      !response ||
      typeof response !== 'object' ||
      !('refresh_token' in response) ||
      typeof response.refresh_token !== 'string' ||
      !/^[\x21-\x7e]{1,4096}$/u.test(response.refresh_token)
    )
      throw new Error();
    const accessToken = await verifyIsolatedExchange({
      keys: input.keys,
      clientId: input.clientId,
      nonce: input.nonce,
      expectedSubject: input.expectedSubject,
      exchange: async () => response,
    });
    await createGoogleCredentials(input.path, {
      clientId: input.clientId,
      clientSecret: input.clientSecret,
      refreshToken: response.refresh_token,
      subject: input.expectedSubject,
    });
    return accessToken;
  } catch {
    throw new Error('Google grant rejected');
  }
}
