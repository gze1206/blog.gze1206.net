import { runSyntheticProvision } from './calendarSyntheticProvision.js';
try {
  const result = await runSyntheticProvision(process.argv.slice(2));
  process.stdout.write(
    `Synthetic provision: ${result.status}; attempts: ${result.attempts}; evidence: ${result.root}\n`,
  );
  if (result.status !== 'created') process.exitCode = 1;
} catch {
  process.stderr.write('Synthetic provision failed or was not explicitly selected.\n');
  process.exitCode = 1;
}
