import { beforeAll, describe, expect, it, vi } from 'vitest';
import { exportJWK, generateKeyPair, SignJWT, type JSONWebKeySet } from 'jose';
import { generate } from 'oidc-token-hash';
import { verifyIsolatedExchange } from './calendarOidc.js';

const clientId = 'client.apps.googleusercontent.com';
const scope = 'openid https://www.googleapis.com/auth/calendar.app.created';
let privateKey: CryptoKey;
let keys: JSONWebKeySet;
beforeAll(async () => {
  const pair = await generateKeyPair('RS256', { extractable: true });
  privateKey = pair.privateKey;
  keys = { keys: [{ ...(await exportJWK(pair.publicKey)), kid: 'synthetic', alg: 'RS256' }] };
});
async function response(
  claims: Record<string, unknown> = {},
  overrides: Record<string, unknown> = {},
) {
  const jwt = await new SignJWT({
    nonce: 'synthetic-nonce',
    at_hash: generate('synthetic-access', 'RS256'),
    ...claims,
  })
    .setProtectedHeader({ alg: 'RS256', kid: 'synthetic' })
    .setIssuer('https://accounts.google.com')
    .setAudience(clientId)
    .setSubject('isolated-subject')
    .setIssuedAt()
    .setExpirationTime('2m')
    .sign(privateKey);
  return {
    id_token: jwt,
    access_token: 'synthetic-access',
    token_type: 'Bearer',
    scope,
    ...overrides,
  };
}
function options(exchange: () => Promise<unknown>) {
  return {
    keys,
    clientId,
    expectedSubject: 'isolated-subject',
    nonce: 'synthetic-nonce',
    exchange,
  };
}

describe('NOR-258 AC-27 signed isolated OIDC exchange', () => {
  it('accepts a verified identity and token from the same exchange', async () => {
    const exchange = vi.fn(() => response());
    await expect(verifyIsolatedExchange(options(exchange))).resolves.toBe('synthetic-access');
    expect(exchange).toHaveBeenCalledTimes(1);
  });
  it.each([
    ['nonce', { nonce: 'wrong' }, {}],
    ['at_hash', { at_hash: 'wrong' }, {}],
    ['scope', {}, { scope: scope + ' https://www.googleapis.com/auth/calendar' }],
    ['access token', {}, { access_token: 'different' }],
  ])('rejects mismatched %s', async (_name, claims, overrides) => {
    await expect(
      verifyIsolatedExchange(options(() => response(claims, overrides))),
    ).rejects.toThrow();
  });
  it('rejects an untrusted signature', async () => {
    const pair = await generateKeyPair('RS256', { extractable: true });
    const wrong = {
      keys: [{ ...(await exportJWK(pair.publicKey)), kid: 'synthetic', alg: 'RS256' }],
    };
    await expect(
      verifyIsolatedExchange({ ...options(() => response()), keys: wrong }),
    ).rejects.toThrow();
  });
  it('rejects an unexpected subject', async () => {
    await expect(
      verifyIsolatedExchange({ ...options(() => response()), expectedSubject: 'other' }),
    ).rejects.toThrow();
  });
});
