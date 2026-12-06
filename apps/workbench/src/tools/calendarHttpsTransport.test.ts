import { EventEmitter } from 'node:events';
import { Readable } from 'node:stream';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => ({
  request: vi.fn(),
  response: { status: 200, body: '{}', hang: false },
}));
vi.mock('node:https', () => ({ default: { request: fake.request } }));
import { createTestGoogleHttpsTransport } from './calendarHttpsTransport.js';

beforeEach(() => {
  fake.request.mockReset();
  fake.response = { status: 200, body: '{}', hang: false };
  fake.request.mockImplementation((_url, _options, callback) => {
    const request = new EventEmitter() as EventEmitter & { end: () => void; destroy: () => void };
    request.destroy = () => {};
    request.end = () => {
      if (fake.response.hang) return;
      const response = Readable.from([Buffer.from(fake.response.body)]) as Readable & {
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
});
