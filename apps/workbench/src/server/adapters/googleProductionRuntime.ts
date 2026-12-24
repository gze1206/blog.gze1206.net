import { runRestoreSubstage } from '../calendarRestoreReconcileCommand.js';
import { lstat, open, readFile, realpath, unlink } from 'node:fs/promises';
import { dirname, isAbsolute, relative, sep } from 'node:path';
import { resolveWorkspacePath } from './paths.js';
import { readProductionProfile } from '../../tools/calendarProductionReceipt.js';
import { createGoogleAccessTokenProvider } from './googleAccessToken.js';
import { GoogleCalendarHttp } from './googleCalendarHttp.js';
import { syncGoogleInbound } from './googleCalendarInbound.js';
import { sendGoogleEvent } from './googleCalendarOutbound.js';
import { verifyProductionCalendar } from './googleCalendarOwnership.js';
import { createProductionCalendarFetch } from './googleProductionFetch.js';
import { reconcileGoogleEvent, resolveGoogleEvent } from './googleCalendarReconcile.js';
import { createGoogleSyncRunner } from './googleSyncRunner.js';
import { withGoogleSyncLock } from './googleSyncLock.js';
import { createGoogleRunBudget } from './googleRunBudget.js';
import { UnifiedScheduleStore } from './unifiedScheduleStore.js';

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;
type Input = {
  home: string;
  repo: string;
  workspace: string;
  clientId: string;
  project: string;
  subject: string;
  timeZone: string;
};
type Dependencies = { fetch: Fetch; now: () => number; createId: () => string };
function inside(parent: string, child: string): boolean {
  const value = relative(parent, child);
  return value === '' || (!value.startsWith(`..${sep}`) && value !== '..' && !isAbsolute(value));
}

/** The supplied fetch must be the platform's authenticated HTTPS implementation. */
export async function createProductionCalendarRuntime(input: Input, deps: Dependencies) {
  try {
    const receipt = await readProductionProfile(input);
    const workspace = await realpath(input.workspace);
    const profile = await realpath(receipt.profile);
    if (inside(workspace, profile) || inside(profile, workspace)) throw new Error();
    const schedule = new UnifiedScheduleStore(workspace, undefined, false, true);
    await schedule.list();
    const budget = createGoogleRunBudget(deps.fetch);
    const token = createGoogleAccessTokenProvider(receipt.credentials, {
      fetch: budget.fetch,
      now: deps.now,
    });
    const transport = createProductionCalendarFetch(receipt.calendarId, budget.fetch);
    const provider = new GoogleCalendarHttp({
      calendarId: receipt.calendarId,
      accessToken: token,
      fetch: transport,
      timeZone: input.timeZone,
      allowMinimalTombstones: true,
    });
    const sync = createGoogleSyncRunner({
      verify: async () =>
        verifyProductionCalendar(receipt.calendarId, await token(), { fetch: budget.fetch }),
      pending: async () => schedule.listGooglePendingIds(),
      recover: async (id) =>
        sendGoogleEvent(schedule, provider, id, {
          recoveryOnly: true,
          confirmMissingDeletes: true,
        }),
      pull: async () =>
        syncGoogleInbound(schedule, provider, deps.createId, undefined, {
          recordConcurrent: true,
          confirmMissingTombstones: true,
        }),
      candidates: async () => schedule.listGoogleCandidates(),
      send: async (id) => sendGoogleEvent(schedule, provider, id, { confirmMissingDeletes: true }),
      reconcile: async (id) => reconcileGoogleEvent(schedule, provider, id),
    });
    return {
      list: async () => {
        const ids = await schedule.listGoogleConflictIds(receipt.calendarId);
        const conflicts = await Promise.all(
          ids.map(async (id) => {
            const conflict = await schedule.readConflict(id);
            return conflict && conflict.resolution === null
              ? { id, local: conflict.local ?? null, remote: conflict.remote }
              : null;
          }),
        );
        return conflicts.filter((value) => value !== null);
      },
      reconcileRestored: () =>
        runRestoreSubstage('lock', () =>
          withGoogleSyncLock(workspace, () =>
            budget.run(async () => {
              const marker = await resolveWorkspacePath(
                workspace,
                '.workbench/schedule-restored.json',
              );
              const before = await runRestoreSubstage('marker', async () => {
                const before = await lstat(marker);
                if (
                  !before.isFile() ||
                  before.isSymbolicLink() ||
                  before.uid !== process.getuid?.() ||
                  (before.mode & 0o077) !== 0 ||
                  before.size > 256 ||
                  (await readFile(marker, 'utf8')) !==
                    JSON.stringify({ format: 1, reconciliationRequired: true })
                )
                  throw new Error('restore reconciliation rejected');
                return before;
              });
              const restored = new UnifiedScheduleStore(workspace, undefined, true, true);
              await runRestoreSubstage('precheck', async () => {
                if (!(await restored.isGoogleRestoreClean(receipt.calendarId))) throw new Error();
              });
              const accessToken = await runRestoreSubstage('token', token);
              await runRestoreSubstage('ownership', () =>
                verifyProductionCalendar(receipt.calendarId, accessToken, { fetch: budget.fetch }),
              );
              await runRestoreSubstage('pull', async () => {
                if (
                  (await syncGoogleInbound(restored, provider, deps.createId, undefined, {
                    confirmMissingTombstones: true,
                  })) !== 'synced'
                )
                  throw new Error('restore reconciliation rejected');
              });
              await runRestoreSubstage('postcheck', async () => {
                if (!(await restored.isGoogleRestoreClean(receipt.calendarId))) throw new Error();
              });
              await runRestoreSubstage('marker_commit', async () => {
                const after = await lstat(marker);
                if (
                  before.ino !== after.ino ||
                  before.dev !== after.dev ||
                  (await readFile(marker, 'utf8')) !==
                    JSON.stringify({ format: 1, reconciliationRequired: true })
                )
                  throw new Error('restore reconciliation rejected');
                await unlink(marker);
                const directory = await open(dirname(marker), 'r');
                try {
                  await directory.sync();
                } finally {
                  await directory.close();
                }
              });
            }),
          ),
        ),
      schedule,
      sync: () => withGoogleSyncLock(workspace, () => budget.run(sync)),
      resolve: (conflictId: string, choice: 'local' | 'remote') =>
        withGoogleSyncLock(workspace, () =>
          budget.run(async () => {
            await verifyProductionCalendar(receipt.calendarId, await token(), {
              fetch: budget.fetch,
            });
            return resolveGoogleEvent(schedule, provider, conflictId, choice);
          }),
        ),
    };
  } catch {
    throw new Error('Google calendar runtime rejected');
  }
}
