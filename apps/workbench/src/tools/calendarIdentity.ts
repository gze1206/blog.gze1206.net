import { createLocalJWKSet, jwtVerify, type JSONWebKeySet } from 'jose';
import { validate } from 'oidc-token-hash';

type Input = {
  keys: JSONWebKeySet;
  clientId: string;
  nonce: string;
  expectedEmail: string;
  response: unknown;
};

/** Verifies identity only; no Calendar scope or Calendar operations are accepted. */
export async function verifyTestIdentity(input: Input): Promise<string> {
  try {
    if (
      !input.clientId ||
      !input.nonce ||
      !input.expectedEmail ||
      !input.response ||
      typeof input.response !== 'object'
    )
      throw new Error();
    const response = input.response as Record<string, unknown>;
    if (
      typeof response.id_token !== 'string' ||
      typeof response.access_token !== 'string' ||
      !/^[\x21-\x7e]+$/u.test(response.access_token) ||
      response.token_type !== 'Bearer' ||
      typeof response.scope !== 'string'
    )
      throw new Error();
    const scopes = response.scope.split(' ');
    const accepted = new Set(['openid', 'email', 'https://www.googleapis.com/auth/userinfo.email']);
    if (
      new Set(scopes).size !== scopes.length ||
      !scopes.includes('openid') ||
      !scopes.some(
        (x) => x === 'email' || x === 'https://www.googleapis.com/auth/userinfo.email',
      ) ||
      scopes.some((x) => !accepted.has(x))
    )
      throw new Error();
    const { payload, protectedHeader } = await jwtVerify(
      response.id_token,
      createLocalJWKSet(input.keys),
      {
        algorithms: ['RS256'],
        issuer: ['https://accounts.google.com', 'accounts.google.com'],
        audience: input.clientId,
        requiredClaims: ['exp', 'iat', 'sub', 'nonce', 'email', 'email_verified'],
      },
    );
    if (
      payload.aud !== input.clientId ||
      typeof payload.sub !== 'string' ||
      !payload.sub ||
      payload.nonce !== input.nonce ||
      payload.email !== input.expectedEmail ||
      payload.email_verified !== true ||
      typeof payload.iat !== 'number' ||
      payload.iat > Math.floor(Date.now() / 1000) ||
      (payload.azp !== undefined && payload.azp !== input.clientId)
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
    return payload.sub;
  } catch {
    throw new Error('isolated identity verification failed');
  }
}
