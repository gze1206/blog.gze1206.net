import { createLocalJWKSet, jwtVerify, type JSONWebKeySet } from 'jose';
import { validate } from 'oidc-token-hash';
import { GOOGLE_CALENDAR_SCOPE } from '../server/adapters/googleCalendarHttp.js';

type Options = {
  keys: JSONWebKeySet;
  clientId: string;
  nonce: string;
  expectedSubject: string;
  exchange: () => Promise<unknown>;
};

/** The caller must authenticate the exchange and supply trusted issuer keys. */
export async function verifyIsolatedExchange(options: Options): Promise<string> {
  try {
    if (!options.clientId || !options.nonce || !options.expectedSubject) throw new Error();
    const value = await options.exchange();
    if (!value || typeof value !== 'object') throw new Error();
    const response = value as Record<string, unknown>;
    if (
      typeof response.id_token !== 'string' ||
      typeof response.access_token !== 'string' ||
      !/^[\x21-\x7e]+$/u.test(response.access_token) ||
      response.token_type !== 'Bearer' ||
      typeof response.scope !== 'string'
    )
      throw new Error();
    const scopes = response.scope.split(' ');
    if (
      scopes.length !== 2 ||
      new Set(scopes).size !== 2 ||
      !scopes.includes('openid') ||
      !scopes.includes(GOOGLE_CALENDAR_SCOPE)
    )
      throw new Error();
    const { payload, protectedHeader } = await jwtVerify(
      response.id_token,
      createLocalJWKSet(options.keys),
      {
        algorithms: ['RS256'],
        issuer: ['https://accounts.google.com', 'accounts.google.com'],
        audience: options.clientId,
        requiredClaims: ['exp', 'iat', 'sub', 'nonce'],
      },
    );
    if (
      payload.aud !== options.clientId ||
      payload.sub !== options.expectedSubject ||
      payload.nonce !== options.nonce ||
      typeof payload.iat !== 'number' ||
      payload.iat > Math.floor(Date.now() / 1000) ||
      (payload.azp !== undefined && payload.azp !== options.clientId)
    )
      throw new Error();
    if (payload.at_hash !== undefined) {
      if (typeof payload.at_hash !== 'string') throw new Error();
      validate(
        { claim: 'at_hash', source: 'access_token' },
        payload.at_hash,
        response.access_token,
        protectedHeader.alg,
      );
    }
    return response.access_token;
  } catch {
    throw new Error('isolated OAuth verification failed');
  }
}
