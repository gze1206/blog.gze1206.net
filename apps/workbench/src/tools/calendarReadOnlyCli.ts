import { spawn } from 'node:child_process';
import { homedir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createReadOnlyGoogleFetch } from './calendarReadOnlyFetch.js';
import { performReadOnly } from './calendarReadOnly.js';
import { runReadOnlyCommand } from './calendarReadOnlyCommand.js';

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
  const count = await runReadOnlyCommand(process.argv.slice(2), {
    run: async (args) => {
      if (process.platform !== 'darwin') throw new Error('macOS required');
      return performReadOnly(args, {
        home: homedir(),
        repo: resolve(dirname(fileURLToPath(import.meta.url)), '../../../..'),
        openBrowser: openSystemBrowser,
        transport: createReadOnlyGoogleFetch,
      });
    },
  });
  process.stdout.write(`Event count: ${count}\n`);
} catch {
  process.stderr.write('Read-only check stopped.\n');
  process.exitCode = 1;
}
