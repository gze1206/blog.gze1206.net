import { join } from 'node:path';
import { replaceGoogleCredentials } from '../server/adapters/googleCredentials.js';
import { readProductionProfile } from './calendarProductionReceipt.js';
import { readPinnedSubject } from './calendarSubjectFile.js';
import { authorizeTestCalendar } from './calendarOAuth.js';
import { createTestGoogleHttpsTransport } from './calendarHttpsTransport.js';

type Transport = Pick<ReturnType<typeof createTestGoogleHttpsTransport>, 'token' | 'verify'>;
type Input = { home: string; repo: string; clientId: string; project: string; subjectFile: string };
type Dependencies = {
  openBrowser: (url: string) => Promise<void>;
  onReady?: () => void;
  transport: (clientId: string, subject: string) => Transport;
};

/** The profile and signed subject must already belong to the intended production calendar. */
export async function reauthorizeProductionCalendar(
  input: Input,
  deps: Dependencies,
): Promise<void> {
  const subject = await readPinnedSubject(input.subjectFile, input.repo);
  const profile = await readProductionProfile({ ...input, subject });
  const transport = deps.transport(input.clientId, subject);
  await authorizeTestCalendar({
    clientId: input.clientId,
    timeoutMs: 600000,
    exchangeTimeoutMs: 120000,
    offlineAccess: true,
    ...(deps.onReady ? { onReady: deps.onReady } : {}),
    openBrowser: deps.openBrowser,
    exchange: async (_endpoint, body) => {
      body.set('client_secret', profile.credentials.clientSecret);
      return transport.token(body.toString());
    },
    verifyExchange: async (response, nonce) => {
      const grant: unknown = structuredClone(response);
      await transport.verify(subject, nonce);
      if (
        !grant ||
        typeof grant !== 'object' ||
        !('refresh_token' in grant) ||
        typeof grant.refresh_token !== 'string' ||
        !/^[\x21-\x7e]{1,4096}$/u.test(grant.refresh_token)
      )
        throw new Error('production grant rejected');
      await replaceGoogleCredentials(
        join(profile.profile, 'credentials.json'),
        profile.credentials,
        { ...profile.credentials, refreshToken: grant.refresh_token },
      );
      return 'verified';
    },
  });
}
