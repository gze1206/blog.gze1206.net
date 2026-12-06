import { spawn } from 'node:child_process';
import { homedir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createTestGoogleHttpsTransport } from './calendarHttpsTransport.js';
import { runProvisionCommand } from './calendarProvisionCommand.js';
import { performIsolatedProvision } from './calendarProvision.js';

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
  await runProvisionCommand(process.argv.slice(2), {
    run: async (args) => {
      if (process.platform !== 'darwin') throw new Error('macOS required');
      await performIsolatedProvision(args, {
        repo: resolve(dirname(fileURLToPath(import.meta.url)), '../../../..'),
        home: homedir(),
        openBrowser: openSystemBrowser,
        transport: (clientId, subject) =>
          createTestGoogleHttpsTransport({
            clientId,
            allowedSubjects: [subject],
            timeoutMs: 120000,
            maxBytes: 131072,
          }),
      });
    },
  });
  process.stdout.write('Isolated calendar provision recorded.\n');
} catch {
  process.stderr.write(
    'Isolated provision stopped; inspect the private profile record before retrying.\n',
  );
  process.exitCode = 1;
}
