import { readIsolatedDesktopConfig } from './calendarCliConfig.js';
import { readPinnedSubject } from './calendarSubjectFile.js';
import { readProvisionReceipt } from './calendarSmokeReceipt.js';
import { createSmokeSession } from './calendarSmokeSession.js';

type Deps = {
  home: string;
  repo: string;
  openBrowser: (url: string) => Promise<void>;
  transport: (calendarId: string) => typeof fetch;
};
export async function performReadOnly(args: readonly string[], deps: Deps): Promise<number> {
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
  const session = await createSmokeSession({
    home: deps.home,
    repo: deps.repo,
    subjectFile,
    clientId: config.clientId,
    project: args[6] ?? '',
    email: config.email,
    clientSecret: config.clientSecret,
    openBrowser: deps.openBrowser,
    fetch: deps.transport(calendarId),
  });
  return countReadOnlyPages(session, 120000);
}

type Page = { items: readonly unknown[]; nextPageToken?: string };
type Pagination = { list: (sync: null, page: string | null, signal: AbortSignal) => Promise<Page> };
/** The overall deadline starts only after interactive authorization has completed. */
export async function countReadOnlyPages(session: Pagination, budgetMs: number): Promise<number> {
  if (!Number.isInteger(budgetMs) || budgetMs < 1) throw new Error('pagination rejected');
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const collect = async () => {
    let count = 0;
    let page: string | null = null;
    const seen = new Set<string>();
    for (let i = 0; i < 1000; i++) {
      if (controller.signal.aborted) throw new Error('pagination deadline exceeded');
      const result = await session.list(null, page, controller.signal);
      if (controller.signal.aborted) throw new Error('pagination deadline exceeded');
      count += result.items.length;
      if (!result.nextPageToken) return count;
      if (seen.has(result.nextPageToken)) throw new Error('pagination rejected');
      seen.add(result.nextPageToken);
      page = result.nextPageToken;
    }
    throw new Error('pagination rejected');
  };
  try {
    return await Promise.race([
      collect(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error('pagination deadline exceeded'));
          controller.abort();
        }, budgetMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
    controller.abort();
  }
}
