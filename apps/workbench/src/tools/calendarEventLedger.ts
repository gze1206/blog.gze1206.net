import { randomBytes } from 'node:crypto';
import { constants } from 'node:fs';
import { open } from 'node:fs/promises';
import { join } from 'node:path';

type RecordEntry = {
  id: string;
  status: 'reserved' | 'uncertain' | 'confirmed' | 'removed';
  etag?: string;
};

/** Append-only private run evidence. Existing runs are never reopened for writes. */
export async function createEventLedger(profile: string) {
  const run = randomBytes(16).toString('hex');
  const path = join(profile, `events-${run}.jsonl`);
  const file = await open(
    path,
    constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW,
    0o600,
  );
  try {
    await file.sync();
    const directory = await open(profile, constants.O_RDONLY);
    try {
      await directory.sync();
    } finally {
      await directory.close();
    }
  } finally {
    await file.close();
  }
  let busy = false;
  return {
    run,
    async append(entry: RecordEntry) {
      if (busy) throw new Error('ledger busy');
      busy = true;
      try {
        const handle = await open(
          path,
          constants.O_WRONLY | constants.O_APPEND | constants.O_NOFOLLOW,
        );
        try {
          const stat = await handle.stat();
          if (
            !stat.isFile() ||
            stat.nlink !== 1 ||
            (stat.mode & 0o777) !== 0o600 ||
            (typeof process.getuid === 'function' && stat.uid !== process.getuid())
          )
            throw new Error();
          await handle.writeFile(`${JSON.stringify(entry)}\n`);
          await handle.sync();
        } finally {
          await handle.close();
        }
      } finally {
        busy = false;
      }
    },
  };
}

/** Recovery is inspection-only: it never restores write authority. */
export async function readEventLedger(profile: string, run: string): Promise<RecordEntry[]> {
  if (!/^[a-f0-9]{32}$/u.test(run)) throw new Error('ledger rejected');
  const file = await open(
    join(profile, `events-${run}.jsonl`),
    constants.O_RDONLY | constants.O_NOFOLLOW,
  );
  try {
    const stat = await file.stat();
    if (
      !stat.isFile() ||
      stat.nlink !== 1 ||
      (stat.mode & 0o777) !== 0o600 ||
      stat.size > 65536 ||
      (typeof process.getuid === 'function' && stat.uid !== process.getuid())
    )
      throw new Error();
    const text = await file.readFile('utf8');
    if (text && !text.endsWith('\n')) throw new Error();
    return text.trim()
      ? text
          .trim()
          .split('\n')
          .map((line) => {
            const value: unknown = JSON.parse(line);
            if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error();
            const row = value as Record<string, unknown>;
            if (
              Object.keys(row).some((key) => !['id', 'status', 'etag'].includes(key)) ||
              typeof row.id !== 'string' ||
              !/^[a-f0-9]{32}$/u.test(row.id) ||
              !['reserved', 'uncertain', 'confirmed', 'removed'].includes(String(row.status)) ||
              (row.etag !== undefined &&
                (typeof row.etag !== 'string' || !/^"[\x21\x23-\x7e]+"$/u.test(row.etag)))
            )
              throw new Error();
            return row as RecordEntry;
          })
      : [];
  } catch {
    throw new Error('ledger rejected');
  } finally {
    await file.close();
  }
}
