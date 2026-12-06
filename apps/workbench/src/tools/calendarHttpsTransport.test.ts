import { EventEmitter } from 'node:events';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { Readable } from 'node:stream';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => ({
  request: vi.fn(),
  response: { status: 200, body: '{}', hang: false },
  bodies: [] as Array<{ url: string; body: string }>,
}));
vi.mock('node:https', () => ({ default: { request: fake.request } }));
import {
  createTestGoogleHttpsTransport,
  createProductionGoogleHttpsTransport,
} from './calendarHttpsTransport.js';

beforeEach(() => {
  fake.request.mockReset();
  fake.bodies = [];
  fake.response = { status: 200, body: '{}', hang: false };
  fake.request.mockImplementation((url, _options, callback) => {
    const request = new EventEmitter() as EventEmitter & {
      end: (body?: string) => void;
      destroy: () => void;
    };
    request.destroy = () => {};
    request.end = (body) => {
      fake.bodies.push({ url: String(url), body: body ?? '' });
      if (fake.response.hang) return;
      const response = (
        fake.response.body === 'stall-stream'
          ? new Readable({ read() {} })
          : Readable.from([Buffer.from(fake.response.body)])
      ) as Readable & {
        statusCode: number;
        headers: object;
      };
      response.statusCode = fake.response.status;
      response.headers = {};
      queueMicrotask(() => callback(response));
    };
    return request;
  });
});
const create = () =>
  createTestGoogleHttpsTransport({
    clientId: 'fixture-client',
    allowedSubjects: ['fixture-subject'],
    timeoutMs: 40,
    maxBytes: 32,
  });

describe('NOR-258 AC-29 test-only HTTPS transport', () => {
  it('uses the fixed token origin and certificate verification', async () => {
    await expect(create().token('fixture-body')).resolves.toEqual({});
    const [url, options] = fake.request.mock.calls[0] ?? [];
    expect(String(url)).toBe('https://oauth2.googleapis.com/token');
    expect(options.rejectUnauthorized).not.toBe(false);
  });
  it('rejects calendar access before a verified allowlisted grant', async () => {
    await expect(create().insert()).rejects.toThrow();
    expect(fake.request).not.toHaveBeenCalled();
  });
  it.each([
    [302, '{}'],
    [200, 'x'.repeat(33)],
  ] as const)('rejects status %i or excessive response size', async (status, body) => {
    fake.response = { status, body, hang: false };
    await expect(create().token('fixture')).rejects.toThrow();
  });
  it('times out a stalled request', async () => {
    fake.response.hang = true;
    await expect(create().token('fixture')).rejects.toThrow();
  });
  it('times out a stalled response body', async () => {
    fake.response.body = 'stall-stream';
    await expect(create().token('fixture')).rejects.toThrow();
  });
  it('verifies the allowlisted grant before issuing dedicated calendar requests', async () => {
    const pair = await generateKeyPair('RS256', { extractable: true });
    const jwk = { ...(await exportJWK(pair.publicKey)), kid: 'fixture', alg: 'RS256' };
    const idToken = await new SignJWT({ nonce: 'fixture-nonce' })
      .setProtectedHeader({ alg: 'RS256', kid: 'fixture' })
      .setIssuer('https://accounts.google.com')
      .setAudience('fixture-client')
      .setSubject('fixture-subject')
      .setIssuedAt()
      .setExpirationTime('2m')
      .sign(pair.privateKey);
    const transport = createTestGoogleHttpsTransport({
      clientId: 'fixture-client',
      allowedSubjects: ['fixture-subject'],
      timeoutMs: 1000,
      maxBytes: 10000,
    });
    fake.response.body = JSON.stringify({
      id_token: idToken,
      access_token: 'fixture-token',
      token_type: 'Bearer',
      scope: 'openid https://www.googleapis.com/auth/calendar.app.created',
    });
    await transport.token('fixture-code');
    await expect(transport.verify('other-subject', 'fixture-nonce')).rejects.toThrow();
    expect(fake.request).toHaveBeenCalledTimes(1);
    fake.response.body = JSON.stringify({ keys: [jwk] });
    await transport.verify('fixture-subject', 'fixture-nonce');
    fake.response.body = JSON.stringify({
      kind: 'calendar#calendar',
      id: 'fixture@group.calendar.google.com',
      summary: 'Isolated test',
      timeZone: 'Asia/Seoul',
    });
    await expect(transport.insert()).resolves.toBe('fixture@group.calendar.google.com');
    expect(JSON.parse(fake.bodies[2]?.body ?? '')).toEqual({ summary: 'Isolated test' });
    fake.response.body = '{}';
    await transport.list();
    expect(fake.request.mock.calls.map(([url]) => String(url))).toEqual([
      'https://oauth2.googleapis.com/token',
      'https://www.googleapis.com/oauth2/v3/certs',
      'https://www.googleapis.com/calendar/v3/calendars',
      'https://www.googleapis.com/calendar/v3/calendars/fixture%40group.calendar.google.com/events',
    ]);
  });
});

it('GH-208 AC-2 creates a named Workbench calendar only after account verification', async () => {
  const pair = await generateKeyPair('RS256', { extractable: true });
  const jwk = { ...(await exportJWK(pair.publicKey)), kid: 'fixture', alg: 'RS256' };
  const idToken = await new SignJWT({ nonce: 'fixture-nonce' })
    .setProtectedHeader({ alg: 'RS256', kid: 'fixture' })
    .setIssuer('https://accounts.google.com')
    .setAudience('fixture-client')
    .setSubject('fixture-subject')
    .setIssuedAt()
    .setExpirationTime('2m')
    .sign(pair.privateKey);
  const transport = createProductionGoogleHttpsTransport({
    clientId: 'fixture-client',
    allowedSubjects: ['fixture-subject'],
    timeoutMs: 1000,
    maxBytes: 10000,
  });
  fake.response.body = JSON.stringify({
    id_token: idToken,
    access_token: 'fixture-token',
    token_type: 'Bearer',
    scope: 'openid https://www.googleapis.com/auth/calendar.app.created',
  });
  await transport.token('fixture-code');
  fake.response.body = JSON.stringify({ keys: [jwk] });
  await transport.verify('fixture-subject', 'fixture-nonce');
  fake.response.body = JSON.stringify({ id: 'fixture@group.calendar.google.com' });
  await transport.insert();
  expect(JSON.parse(fake.bodies[2]?.body ?? '')).toEqual({ summary: 'Workbench' });
});
