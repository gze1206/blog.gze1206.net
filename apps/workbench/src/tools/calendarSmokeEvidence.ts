import { randomBytes } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, open, realpath, rename } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import { z } from 'zod';

const identifier = z
  .string()
  .regex(/^[A-Za-z0-9_-]{1,320}$/u)
  .refine((value) => value.toLowerCase() !== 'primary');
const calendarIdentifier = z
  .string()
  .regex(/^[A-Za-z0-9._@-]{1,320}$/u)
  .refine((value) => !['primary', '.', '..'].includes(value.toLowerCase()));
const schema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('prepared'), events: z.array(identifier).length(0) }).strict(),
  z.object({ status: z.literal('creating'), events: z.array(identifier).length(0) }).strict(),
  z
    .object({
      status: z.literal('created'),
      calendarId: calendarIdentifier,
      events: z.array(identifier).max(100),
    })
    .strict(),
]);
type State = z.infer<typeof schema>;

async function directory(root: string): Promise<string> {
  if (!isAbsolute(root)) throw new Error('evidence rejected');
  const info = await lstat(root);
  if (
    !info.isDirectory() ||
    info.isSymbolicLink() ||
    (info.mode & 0o777) !== 0o700 ||
    (typeof process.getuid === 'function' && info.uid !== process.getuid())
  )
    throw new Error('evidence rejected');
  return realpath(root);
}
async function syncDirectory(root: string): Promise<void> {
  const handle = await open(root, constants.O_RDONLY);
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
}
async function persist(root: string, state: State, initial: boolean): Promise<void> {
  const target = join(root, 'evidence.json');
  const path = initial ? target : join(root, `.evidence-${randomBytes(16).toString('hex')}`);
  const file = await open(
    path,
    constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW,
    0o600,
  );
  try {
    await file.writeFile(JSON.stringify(state), 'utf8');
    await file.sync();
  } finally {
    await file.close();
  }
  if (!initial) await rename(path, target);
  await syncDirectory(root);
}
function handle(root: string, initial: State) {
  let state = initial;
  async function update(next: State) {
    await persist(root, next, false);
    state = next;
  }
  return {
    snapshot: () => structuredClone(state),
    async beginCalendar() {
      if (state.status !== 'prepared') throw new Error('evidence transition rejected');
      await update({ status: 'creating', events: [] });
    },
    async confirmCalendar(value: string) {
      if (state.status !== 'creating' || !calendarIdentifier.safeParse(value).success)
        throw new Error('evidence transition rejected');
      await update({ status: 'created', calendarId: value, events: [] });
    },
    async trackEvent(value: string) {
      if (
        state.status !== 'created' ||
        !identifier.safeParse(value).success ||
        state.events.includes(value) ||
        state.events.length >= 100
      )
        throw new Error('evidence transition rejected');
      await update({ ...state, events: [...state.events, value] });
    },
  };
}
/** Single-writer synthetic experiment; the caller must not reuse a root concurrently. */
export async function createSmokeEvidence(path: string) {
  const root = await directory(path);
  const state: State = { status: 'prepared', events: [] };
  await persist(root, state, true);
  return handle(root, state);
}
export async function openSmokeEvidence(path: string) {
  const root = await directory(path);
  const file = await open(join(root, 'evidence.json'), constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const stat = await file.stat();
    if (
      !stat.isFile() ||
      stat.nlink !== 1 ||
      (stat.mode & 0o777) !== 0o600 ||
      stat.size > 65536 ||
      (typeof process.getuid === 'function' && stat.uid !== process.getuid())
    )
      throw new Error('evidence rejected');
    const value: unknown = JSON.parse(await file.readFile('utf8'));
    const state = schema.parse(value);
    if (new Set(state.events).size !== state.events.length) throw new Error('evidence rejected');
    return handle(root, state);
  } finally {
    await file.close();
  }
}
