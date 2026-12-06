import { runCalendarDryRun } from './calendarDryRun.js';

try {
  const result = await runCalendarDryRun(process.argv.slice(2));
  process.stdout.write(`Synthetic events: ${result.events}\n`);
} catch {
  process.stderr.write('Dry run requires exactly --dry-run.\n');
  process.exitCode = 1;
}
