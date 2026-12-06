import { mkdtemp, rm } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { expect, it } from 'vitest';
import { readGoogleCredentials } from '../server/adapters/googleCredentials.js';
import { persistVerifiedGoogleGrant } from './calendarProductionGrant.js';

it('GH-208 AC-2 stores a refresh token only after the signed account and nonce match', async () => {
  const dir = await mkdtemp(join(homedir(), '.gh208-grant-'));
  try {
    const pair = await generateKeyPair('RS256', { extractable: true });
    const keys = { keys: [{ ...(await exportJWK(pair.publicKey)), kid: 'test', alg: 'RS256' }] };
    const clientId = 'test.apps.googleusercontent.com';
    const jwt = await new SignJWT({ nonce: 'nonce' })
      .setProtectedHeader({ alg: 'RS256', kid: 'test' })
      .setIssuer('https://accounts.google.com')
      .setAudience(clientId)
      .setSubject('verified-subject')
      .setIssuedAt()
      .setExpirationTime('2m')
      .sign(pair.privateKey);
    const response = {
      id_token: jwt,
      access_token: 'synthetic-access',
      refresh_token: 'synthetic-refresh',
      token_type: 'Bearer',
      scope: 'openid https://www.googleapis.com/auth/calendar.app.created',
    };
    const path = join(dir, 'credentials.json');
    const input = {
      keys,
      clientId,
      clientSecret: 'synthetic-secret',
      expectedSubject: 'verified-subject',
      nonce: 'nonce',
      response,
      path,
    };
    await expect(
      persistVerifiedGoogleGrant({ ...input, expectedSubject: 'wrong' }),
    ).rejects.toThrow();
    expect(await persistVerifiedGoogleGrant(input)).toBe('synthetic-access');
    expect(await readGoogleCredentials(path)).toEqual({
      clientId,
      clientSecret: 'synthetic-secret',
      refreshToken: 'synthetic-refresh',
      subject: 'verified-subject',
    });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
