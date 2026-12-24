import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { describe, expect, it } from 'vitest';
import { verifyTestIdentity } from './calendarIdentity.js';

describe('NOR-258 AC-31 isolated identity', () => {
  it.each([
    ['valid', true],
    ['email', false],
    ['unverified', false],
    ['scope', false],
    ['nonce', false],
  ] as const)('handles %s identity', async (mode, valid) => {
    const pair = await generateKeyPair('RS256', { extractable: true });
    const keys = { keys: [{ ...(await exportJWK(pair.publicKey)), kid: 'fixture', alg: 'RS256' }] };
    const id_token = await new SignJWT({
      nonce: mode === 'nonce' ? 'other' : 'fixture-nonce',
      email: mode === 'email' ? 'other@example.test' : 'fixture@example.test',
      email_verified: mode !== 'unverified',
    })
      .setProtectedHeader({ alg: 'RS256', kid: 'fixture' })
      .setIssuer('https://accounts.google.com')
      .setAudience('fixture-client')
      .setSubject('fixture-subject')
      .setIssuedAt()
      .setExpirationTime('2m')
      .sign(pair.privateKey);
    const response = {
      id_token,
      access_token: 'fixture-token',
      token_type: 'Bearer',
      scope:
        mode === 'scope'
          ? 'openid https://www.googleapis.com/auth/calendar'
          : 'openid https://www.googleapis.com/auth/userinfo.email',
    };
    const result = verifyTestIdentity({
      keys,
      response,
      nonce: 'fixture-nonce',
      clientId: 'fixture-client',
      expectedEmail: 'fixture@example.test',
    });
    if (valid) await expect(result).resolves.toBe('fixture-subject');
    else await expect(result).rejects.toThrow();
  });
});
