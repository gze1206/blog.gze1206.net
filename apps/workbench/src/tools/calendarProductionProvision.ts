import { createHash } from 'node:crypto';
import { lstat, mkdir, open, realpath } from 'node:fs/promises';
import { constants } from 'node:fs';
import { isAbsolute, join, relative, sep } from 'node:path';
import { readIsolatedDesktopConfig } from './calendarCliConfig.js';
import { readPinnedSubject } from './calendarSubjectFile.js';
import { createSmokeEvidence } from './calendarSmokeEvidence.js';
import { authorizeTestCalendar } from './calendarOAuth.js';
import { createTestGoogleHttpsTransport } from './calendarHttpsTransport.js';
import { createGoogleCredentials } from '../server/adapters/googleCredentials.js';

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

/** Injected transport must authenticate Google HTTPS and verify the same exchange. */
export async function performProductionProvision(
  args: readonly string[],
  deps: Deps,
): Promise<void> {
  if (
    args.length !== 11 ||
    args[0] !== '--provision-production' ||
    args[1] !== '--credentials' ||
    args[3] !== '--client-id' ||
    args[5] !== '--project' ||
    args[7] !== '--email' ||
    args[9] !== '--subject-file'
  )
    throw new Error('production provision rejected');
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
  const base = join(home, '.workbench-calendar-production');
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
    offlineAccess: true,
    exchangeTimeoutMs: 120000,
    ...(deps.onReady ? { onReady: deps.onReady } : {}),
    openBrowser: deps.openBrowser,
    exchange: async (_endpoint, body) => {
      body.set('client_secret', config.clientSecret);
      return transport.token(body.toString());
    },
    verifyExchange: async (response, nonce) => {
      const grant: unknown = structuredClone(response);
      await transport.verify(subject, nonce);
      if (
        !grant ||
        typeof grant !== 'object' ||
        !('refresh_token' in grant) ||
        typeof grant.refresh_token !== 'string' ||
        !/^[\x21-\x7e]{1,4096}$/u.test(grant.refresh_token)
      )
        throw new Error('production grant rejected');
      await createGoogleCredentials(join(profile, 'credentials.json'), {
        clientId: config.clientId,
        clientSecret: config.clientSecret,
        refreshToken: grant.refresh_token,
        subject,
      });
      return 'verified';
    },
  });
  await evidence.beginCalendar();
  const calendarId = await transport.insert();
  await evidence.confirmCalendar(calendarId);
}
