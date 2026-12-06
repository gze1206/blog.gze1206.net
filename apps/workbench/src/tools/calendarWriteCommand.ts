import { readIsolatedDesktopConfig } from './calendarCliConfig.js';
import { readPinnedSubject } from './calendarSubjectFile.js';
import { readProvisionReceipt } from './calendarSmokeReceipt.js';
import { createSmokeWriteSession } from './calendarSmokeSession.js';

type Deps = {
  home: string;
  repo: string;
  openBrowser: (url: string) => Promise<void>;
  transport: (id: string) => typeof fetch;
  insertFetch?: typeof fetch;
};

/** Explicitly opted-in fixed synthetic scenarios; no caller-selected event or calendar IDs. */
export async function runWriteCommand(args: readonly string[], deps: Deps): Promise<number> {
  const names = [
    '--live-synthetic',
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
    throw new Error('write command rejected');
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
  const session = await createSmokeWriteSession({
    home: deps.home,
    repo: deps.repo,
    subjectFile,
    clientId: config.clientId,
    clientSecret: config.clientSecret,
    project: args[6] ?? '',
    email: config.email,
    openBrowser: deps.openBrowser,
    fetch: deps.transport(calendarId),
    ...(deps.insertFetch ? { insertFetch: deps.insertFetch } : {}),
  });
  const samples = [
    {
      summary: 'Synthetic timed',
      start: { dateTime: '2026-12-03T10:00:00Z' },
      end: { dateTime: '2026-12-03T11:00:00Z' },
    },
    { summary: 'Synthetic all-day', start: { date: '2026-12-01' }, end: { date: '2026-12-02' } },
  ];
  for (const sample of samples) {
    const id = await session.create(sample);
    await session.update(id, { summary: `${sample.summary} updated` });
    await session.remove(id);
  }
  return samples.length;
}
