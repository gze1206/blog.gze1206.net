import { spawn } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readIsolatedDesktopConfig } from './calendarCliConfig.js';
import { createTestGoogleHttpsTransport } from './calendarHttpsTransport.js';
import { IDENTITY_OAUTH_TIMEOUTS, identityConsentNotice } from './calendarIdentityConfig.js';
import { authorizeTestCalendar } from './calendarOAuth.js';
import { runIdentityCommand } from './calendarIdentityRunner.js';

async function openSystemBrowser(url: string): Promise<void> {
  await new Promise<void>((resolvePromise, reject) => {
    const child = spawn('/usr/bin/osascript', [], { stdio: ['pipe', 'ignore', 'ignore'] });
    child.on('error', reject);
    child.on('exit', (code) =>
      code === 0 ? resolvePromise() : reject(new Error('browser unavailable')),
    );
    child.stdin.on('error', reject);
    child.stdin.end(`open location ${JSON.stringify(url)}\n`);
  });
}
async function run(args: readonly string[]): Promise<string> {
  if (process.platform !== 'darwin') throw new Error('macOS required');
  const repoPath = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
  const config = await readIsolatedDesktopConfig({
    path: args[2] ?? '',
    repoPath,
    expectedClientId: args[4] ?? '',
    expectedProject: args[6] ?? '',
    expectedEmail: args[8] ?? '',
  });
  const transport = createTestGoogleHttpsTransport({
    clientId: config.clientId,
    allowedSubjects: ['identity-only'],
    timeoutMs: 120000,
    maxBytes: 131072,
  });
  return authorizeTestCalendar({
    clientId: config.clientId,
    ...IDENTITY_OAUTH_TIMEOUTS,
    identityOnly: true,
    onReady: () => process.stderr.write(identityConsentNotice(IDENTITY_OAUTH_TIMEOUTS.timeoutMs)),
    openBrowser: openSystemBrowser,
    exchange: async (_endpoint, body) => {
      body.set('client_secret', config.clientSecret);
      return transport.token(body.toString());
    },
    verifyExchange: async (_response, nonce) => transport.identify(config.email, nonce),
  });
}
try {
  const subject = await runIdentityCommand(process.argv.slice(2), { run });
  process.stdout.write(`Verified subject: ${subject}\n`);
} catch {
  process.stderr.write('Identity confirmation failed or was not explicitly selected.\n');
  process.exitCode = 1;
}
