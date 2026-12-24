import { createHash } from 'node:crypto';
import { lstat, realpath } from 'node:fs/promises';
import { isAbsolute, join, relative, sep } from 'node:path';
import { openSmokeEvidence } from './calendarSmokeEvidence.js';

type Input = { home: string; repo: string; clientId: string; project: string; subject: string };

/** Read-only, fail-closed lookup; never accept a calendar ID from caller input. */
export async function readProvisionProfile(
  input: Input,
): Promise<{ calendarId: string; profile: string }> {
  try {
    if (
      !isAbsolute(input.home) ||
      !isAbsolute(input.repo) ||
      !input.clientId ||
      !input.project ||
      !/^[0-9]{1,255}$/u.test(input.subject)
    )
      throw new Error();
    const home = await realpath(input.home);
    const repo = await realpath(input.repo);
    const base = join(home, '.workbench-calendar-isolated');
    const baseStat = await lstat(base);
    if (
      !baseStat.isDirectory() ||
      baseStat.isSymbolicLink() ||
      (baseStat.mode & 0o777) !== 0o700 ||
      (typeof process.getuid === 'function' && baseStat.uid !== process.getuid())
    )
      throw new Error();
    const canonical = await realpath(base);
    const rel = relative(repo, canonical);
    if (rel === '' || (!rel.startsWith(`..${sep}`) && rel !== '..' && !isAbsolute(rel)))
      throw new Error();
    const key = createHash('sha256')
      .update(`${input.clientId}\0${input.project}\0${input.subject}`)
      .digest('hex');
    const profile = join(canonical, key);
    const info = await lstat(profile);
    if (
      !info.isDirectory() ||
      info.isSymbolicLink() ||
      (info.mode & 0o777) !== 0o700 ||
      (typeof process.getuid === 'function' && info.uid !== process.getuid())
    )
      throw new Error();
    const evidence = await openSmokeEvidence(profile);
    const snapshot = evidence.snapshot();
    if (snapshot.status !== 'created' || snapshot.events.length !== 0) throw new Error();
    return { calendarId: snapshot.calendarId, profile };
  } catch {
    throw new Error('provision receipt rejected');
  }
}

export async function readProvisionReceipt(input: Input): Promise<string> {
  return (await readProvisionProfile(input)).calendarId;
}
