import { spawn } from 'node:child_process';
import { homedir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createReadOnlyGoogleFetch } from './calendarReadOnlyFetch.js';
import { runInboundCommand } from './calendarInboundCommand.js';
import { runInboundCli } from './calendarInboundDiagnostics.js';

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
  await runInboundCli(
    async ({ setStage, ready, setPullDiagnostic }) => {
      if (process.platform !== 'darwin') throw new Error('macOS required');
      return runInboundCommand(process.argv.slice(2), {
        home: homedir(),
        repo: resolve(dirname(fileURLToPath(import.meta.url)), '../../../..'),
        openBrowser,
        onReady: ready,
        transport: createReadOnlyGoogleFetch,
        onStage: setStage,
        onPullDiagnostic: setPullDiagnostic,
      });
    },
    (line) => process.stdout.write(`${line}\n`),
  );
} catch {
  process.exitCode = 1;
}
