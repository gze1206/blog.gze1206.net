import { runSyntheticSmoke } from './calendarSyntheticSmoke.js';
try {
  const result = await runSyntheticSmoke(process.argv.slice(2));
  process.stdout.write(
    `Synthetic scenarios: ${result.scenarios}; remaining: ${result.remaining}\n`,
  );
} catch {
  process.stderr.write('Synthetic smoke failed or was not explicitly selected.\n');
  process.exitCode = 1;
}
