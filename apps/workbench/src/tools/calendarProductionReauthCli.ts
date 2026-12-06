import { spawn } from 'node:child_process';
import { homedir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createProductionGoogleHttpsTransport } from './calendarHttpsTransport.js';
import { reauthorizeProductionCalendar } from './calendarProductionReauth.js';
import { runProductionReauthCommand } from './calendarProductionReauthCommand.js';

async function openSystemBrowser(url: string): Promise<void> {
  await new Promise<void>((done, reject) => {
    const child = spawn('/usr/bin/osascript', [], { stdio: ['pipe', 'ignore', 'ignore'] });
    child.on('error', reject);
    child.on('exit', (code) => (code === 0 ? done() : reject(new Error('browser unavailable'))));
    child.stdin.on('error', reject);
    child.stdin.end(`open location ${JSON.stringify(url)}\n`);
  });
}
try {
  await runProductionReauthCommand(process.argv.slice(2), async (input) => {
    if (process.platform !== 'darwin') throw new Error('macOS required');
    await reauthorizeProductionCalendar(
      {
        ...input,
        home: homedir(),
        repo: resolve(dirname(fileURLToPath(import.meta.url)), '../../../..'),
      },
      {
        openBrowser: openSystemBrowser,
        onReady: () => process.stderr.write('BROWSER_READY: complete consent within 10 minutes.\n'),
        transport: (clientId, subject) =>
          createProductionGoogleHttpsTransport({
            clientId,
            allowedSubjects: [subject],
            timeoutMs: 120000,
            maxBytes: 131072,
          }),
      },
    );
  });
  process.stdout.write('Production authorization refreshed.\n');
} catch {
  process.stderr.write(
    'REAUTH_FAILED: preserve the existing profile and inspect before retrying.\n',
  );
  process.exitCode = 1;
}
