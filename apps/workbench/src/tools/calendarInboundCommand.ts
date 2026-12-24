import type { InboundStage, PullPhase, PullReason } from './calendarInboundDiagnostics.js';
import { readIsolatedDesktopConfig } from './calendarCliConfig.js';
import { readPinnedSubject } from './calendarSubjectFile.js';
import { readProvisionReceipt } from './calendarSmokeReceipt.js';
import { runInboundSmoke } from './calendarInboundSmoke.js';

type Deps = {
  home: string;
  repo: string;
  openBrowser: (url: string) => Promise<void>;
  transport: (id: string) => typeof fetch;
  insertFetch?: typeof fetch;
  onStage?: (stage: InboundStage) => void;
  onReady?: () => void;
  onPullDiagnostic?: (phase: PullPhase, reason: PullReason, status?: number) => void;
};

/** Explicitly opted-in fixed synthetic scenarios; no caller-selected event or calendar IDs. */
export async function runInboundCommand(args: readonly string[], deps: Deps): Promise<number> {
  const names = [
    '--live-inbound-synthetic',
    '--credentials',
    '--client-id',
    '--project',
    '--email',
    '--subject-file',
  ];
  if (
    args.length !== 11 ||
    args[0] !== names[0] ||
    ![1, 3, 5, 7, 9].every((index, i) => args[index] === names[i + 1] && !!args[index + 1])
  )
    throw new Error('inbound command rejected');
  const config = await readIsolatedDesktopConfig({
    path: args[2] ?? '',
    repoPath: deps.repo,
    expectedClientId: args[4] ?? '',
    expectedProject: args[6] ?? '',
    expectedEmail: args[8] ?? '',
  });
  const subjectFile = args[10] ?? '';
  const subject = await readPinnedSubject(subjectFile, deps.repo);
  const calendarId = await readProvisionReceipt({
    home: deps.home,
    repo: deps.repo,
    clientId: config.clientId,
    project: args[6] ?? '',
    subject,
  });
  await runInboundSmoke({
    home: deps.home,
    repo: deps.repo,
    subjectFile,
    clientId: config.clientId,
    clientSecret: config.clientSecret,
    project: args[6] ?? '',
    email: config.email,
    openBrowser: deps.openBrowser,
    ...(deps.onStage ? { onStage: deps.onStage } : {}),
    ...(deps.onPullDiagnostic ? { onPullDiagnostic: deps.onPullDiagnostic } : {}),
    ...(deps.onReady ? { onReady: deps.onReady } : {}),
    fetch: deps.transport(calendarId),
    ...(deps.insertFetch ? { insertFetch: deps.insertFetch } : {}),
  });
  return 2;
}
