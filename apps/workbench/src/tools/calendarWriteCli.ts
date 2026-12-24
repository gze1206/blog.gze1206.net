import { spawn } from 'node:child_process';
import { homedir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createReadOnlyGoogleFetch } from './calendarReadOnlyFetch.js';
import { runWriteCommand } from './calendarWriteCommand.js';

async function openBrowser(url: string): Promise<void> {
  await new Promise<void>((done, reject) => {
    const child = spawn('/usr/bin/osascript', [], { stdio: ['pipe', 'ignore', 'ignore'] });
    child.on('error', reject);
    child.on('exit', (code) => (code === 0 ? done() : reject(new Error('browser unavailable'))));
    child.stdin.on('error', reject);
    child.stdin.end(`open location ${JSON.stringify(url)}\n`);
  });
}
try {
  if (process.platform !== 'darwin') throw new Error('macOS required');
  const count = await runWriteCommand(process.argv.slice(2), {
    home: homedir(),
    repo: resolve(dirname(fileURLToPath(import.meta.url)), '../../../..'),
    openBrowser,
    transport: createReadOnlyGoogleFetch,
  });
  process.stdout.write(`Scenarios completed: ${count}\n`);
} catch {
  process.stderr.write('Synthetic write check stopped; inspect private evidence.\n');
  process.exitCode = 1;
}
