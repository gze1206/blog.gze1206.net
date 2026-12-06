import { runSyntheticSmoke } from './calendarSyntheticSmoke.js';
import { runSyntheticInboundSmoke } from './calendarSyntheticInbound.js';
try {
  const result = await runSyntheticSmoke(process.argv.slice(2));
  const inbound = await runSyntheticInboundSmoke();
  process.stdout.write(
    `Synthetic outbound: ${result.scenarios}; inbound: ${inbound.inbound}; reopened: ${inbound.reopened}; conflict: ${inbound.conflict}; remaining: ${result.remaining + inbound.remaining}\n`,
  );
} catch {
  process.stderr.write('Synthetic smoke failed or was not explicitly selected.\n');
  process.exitCode = 1;
}
