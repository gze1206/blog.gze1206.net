import { get } from 'node:http';
import { expect, it } from 'vitest';
import { authorizeTestCalendar } from './calendarOAuth.js';

it('GH-208 AC-2 requests offline consent only with verified identity', async () => {
  const result = await authorizeTestCalendar({
    clientId: '123-example.apps.googleusercontent.com',
    timeoutMs: 2000,
    offlineAccess: true,
    exchange: async () => ({ synthetic: true }),
    verifyExchange: async () => 'verified',
    openBrowser: async (value) => {
      const url = new URL(value);
      expect(url.searchParams.get('access_type')).toBe('offline');
      expect(url.searchParams.get('prompt')).toBe('consent');
      const redirect = new URL(url.searchParams.get('redirect_uri') ?? '');
      redirect.searchParams.set('state', url.searchParams.get('state') ?? '');
      redirect.searchParams.set('code', 'synthetic');
      await new Promise<void>((resolve, reject) => {
        get(redirect.toString(), (response) => {
          response.resume();
          response.on('end', resolve);
        }).on('error', reject);
      });
    },
  });
  expect(result).toBe('verified');
});

it('GH-208 AC-2 refuses offline access without verified identity', async () => {
  let opened = false;
  await expect(
    authorizeTestCalendar({
      clientId: '123-example.apps.googleusercontent.com',
      timeoutMs: 1000,
      offlineAccess: true,
      exchange: async () => ({}),
      openBrowser: async () => {
        opened = true;
      },
    }),
  ).rejects.toThrow('invalid OAuth configuration');
  expect(opened).toBe(false);
});
