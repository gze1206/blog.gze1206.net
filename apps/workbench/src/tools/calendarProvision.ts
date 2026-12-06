import { createHash } from 'node:crypto';
import { lstat, mkdir, open, realpath } from 'node:fs/promises';
import { constants } from 'node:fs';
import { isAbsolute, join, relative, sep } from 'node:path';
import { readIsolatedDesktopConfig } from './calendarCliConfig.js';
import { readPinnedSubject } from './calendarSubjectFile.js';
import { createSmokeEvidence } from './calendarSmokeEvidence.js';
import { authorizeTestCalendar } from './calendarOAuth.js';
import { createTestGoogleHttpsTransport } from './calendarHttpsTransport.js';

type Transport = Pick<
  ReturnType<typeof createTestGoogleHttpsTransport>,
  'token' | 'verify' | 'insert'
>;
type Deps = {
  repo: string;
  home: string;
  openBrowser: (url: string) => Promise<void>;
  onReady?: () => void;
  transport: (clientId: string, subject: string) => Transport;
};

/** A permanent exclusive profile directory prevents retry after any interrupted attempt. */
export async function performIsolatedProvision(args: readonly string[], deps: Deps): Promise<void> {
  const config = await readIsolatedDesktopConfig({
    path: args[2] ?? '',
    repoPath: deps.repo,
    expectedClientId: args[4] ?? '',
    expectedProject: args[6] ?? '',
    expectedEmail: args[8] ?? '',
  });
  const subject = await readPinnedSubject(args[10] ?? '', deps.repo);
  if (!isAbsolute(deps.home)) throw new Error('profile rejected');
  const home = await realpath(deps.home);
  const repo = await realpath(deps.repo);
  const homeRel = relative(repo, home);
  if (
    homeRel === '' ||
    (!homeRel.startsWith(`..${sep}`) && homeRel !== '..' && !isAbsolute(homeRel))
  )
    throw new Error('profile rejected');
  const base = join(home, '.workbench-calendar-isolated');
  try {
    await mkdir(base, { mode: 0o700 });
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'EEXIST')) throw error;
  }
  const homeDir = await open(home, constants.O_RDONLY);
  try {
    await homeDir.sync();
  } finally {
    await homeDir.close();
  }
  const stat = await lstat(base);
  if (
    !stat.isDirectory() ||
    stat.isSymbolicLink() ||
    (stat.mode & 0o777) !== 0o700 ||
    (typeof process.getuid === 'function' && stat.uid !== process.getuid())
  )
    throw new Error('profile rejected');
  const canonical = await realpath(base);
  const rel = relative(repo, canonical);
  if (rel === '' || (!rel.startsWith(`..${sep}`) && rel !== '..' && !isAbsolute(rel)))
    throw new Error('profile rejected');
  const key = createHash('sha256')
    .update(`${config.clientId}\0${args[6]}\0${subject}`)
    .digest('hex');
  const profile = join(canonical, key);
  await mkdir(profile, { mode: 0o700 });
  const baseDir = await open(canonical, constants.O_RDONLY);
  try {
    await baseDir.sync();
  } finally {
    await baseDir.close();
  }
  const evidence = await createSmokeEvidence(profile);
  const transport = deps.transport(config.clientId, subject);
  await authorizeTestCalendar({
    clientId: config.clientId,
    timeoutMs: 600000,
    exchangeTimeoutMs: 120000,
    ...(deps.onReady ? { onReady: deps.onReady } : {}),
    openBrowser: deps.openBrowser,
    exchange: async (_endpoint, body) => {
      body.set('client_secret', config.clientSecret);
      return transport.token(body.toString());
    },
    verifyExchange: async (_response, nonce) => {
      await transport.verify(subject, nonce);
      return 'verified';
    },
  });
  await evidence.beginCalendar();
  const calendarId = await transport.insert();
  await evidence.confirmCalendar(calendarId);
}
