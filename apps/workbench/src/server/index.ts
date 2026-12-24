import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';

import { bookSlug } from '../core/books/metadata.js';
import { calendarDateInTimeZone } from '../core/reviews/calendar.js';
import { BookAssetStore } from './adapters/bookAssets.js';
import { createBookMetadataProvider } from './adapters/bookMetadata.js';
import { ServerFileStore } from './adapters/fileStore.js';
import { createScheduleStoreForStartup } from './adapters/scheduleStartup.js';
import { createProductionCalendarRuntime } from './adapters/googleProductionRuntime.js';
import { startGoogleSyncService } from './adapters/googleSyncService.js';
import { readPinnedSubject } from '../tools/calendarSubjectFile.js';
import { ServerJournalStore } from './adapters/journalStore.js';
import { PublicBlogAdapter } from './adapters/publicBlog.js';
import { ProductionRemotePolicy } from './adapters/remotePolicy.js';

import { createGitHubPullLookup } from './adapters/githubPulls.js';
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { seedWorkspaceTemplates } from './seedTemplates.js';
import { createWorkbenchId } from './workbenchId.js';

// 설정 검증은 전부 `loadConfig` 안에 있다(NOR-148). 여기서 env 를 다시 읽지 않는다 —
// 두 곳에서 읽으면 한쪽만 검증된 값이 흘러 들어간다.
const config = loadConfig();
const RELAY_LEDGER_PATH = '/data/relay/ledger';

// 새 작업 공간이면 만들 수 있는 것이 하나도 안 보인다. 부팅할 때 기본 템플릿만 깔아 준다(NOR-191).
const seeded = await seedWorkspaceTemplates({
  workspaceRoot: config.workspaceRoot,
  seedRoot: fileURLToPath(new URL('../../workspace-seed/templates', import.meta.url)),
});
if (seeded.length > 0) console.log(`기본 템플릿을 깔았습니다: ${seeded.join(', ')}`);

const scheduleStore = await createScheduleStoreForStartup(
  config.workspaceRoot,
  config.googleCalendar !== null,
);
const calendar = config.googleCalendar
  ? await createProductionCalendarRuntime(
      {
        ...config.googleCalendar,
        subject: await readPinnedSubject(config.googleCalendar.subjectFile, config.workspaceRoot),
        repo: config.workspaceRoot,
        workspace: config.workspaceRoot,
        timeZone: config.appTimeZone,
      },
      { fetch: globalThis.fetch, now: Date.now, createId: createWorkbenchId },
    )
  : null;

let calendarStatus: 'disabled' | 'waiting' | 'complete' | 'deferred' | 'failed' = calendar
  ? 'waiting'
  : 'disabled';

const app = createApp(
  new ServerFileStore(config.workspaceRoot),
  new ServerJournalStore(config.workspaceRoot),
  new PublicBlogAdapter({
    privateRoot: config.workspaceRoot,
    remote: config.publicBlogRemote,
    branch: config.publicBlogBranch,
    workBase: config.publishWorkBase,
    outboxRoot: config.publishOutboxRoot,
    author: {
      name: config.publishAuthorName,
      email: config.publishAuthorEmail,
    },
    remotePolicy: new ProductionRemotePolicy({
      allowedHost: new URL(config.publicBlogRemote).hostname,
      expectedPath: new URL(config.publicBlogRemote).pathname,
    }),
  }),
  {
    clock: () => new Date(),
    createId: createWorkbenchId,
    timeZone: config.appTimeZone,
  },
  {
    provider: createBookMetadataProvider({ nlkSeojiCertKey: config.nlkSeojiCertKey }),
    assets: new BookAssetStore({ workspaceRoot: config.workspaceRoot }),
    options: {
      today: () => calendarDateInTimeZone(new Date(), config.appTimeZone),
      slugify: bookSlug,
    },
  },
  {
    // 릴레이가 쓰는 ledger 의 공개 사본. compose 가 읽기 전용으로 마운트한다(NOR-228).
    readLedger: () => readFile(RELAY_LEDGER_PATH, 'utf8'),
    // PUBLIC_BLOG_REMOTE 는 loadConfig 가 https://github.com/<owner>/<repo> 로 검증했다.
    lookupPull: createGitHubPullLookup({
      repo: new URL(config.publicBlogRemote).pathname.replace(/^\/|\.git$/gu, ''),
    }),
  },
  scheduleStore,
  {
    list: calendar?.list ?? (async () => []),
    resolve: calendar?.resolve ?? (async () => 'unsupported'),
    status: () => calendarStatus,
  },
);

app.use('*', serveStatic({ root: './dist/web' }));
app.get('*', serveStatic({ path: './dist/web/index.html' }));

const server = serve({
  fetch: app.fetch,
  hostname: '127.0.0.1',
  port: Number(process.env.PORT ?? '3000'),
});

if (calendar && config.googleCalendar) {
  const stopSync = startGoogleSyncService(
    calendar.sync,
    config.googleCalendar.intervalMs,
    (status) => {
      calendarStatus = status;
      if (status !== 'complete') console.error(`Google calendar synchronization ${status}`);
    },
  );
  for (const signal of ['SIGTERM', 'SIGINT'] as const) {
    process.once(signal, () => {
      server.close();
      void stopSync().finally(() => process.exit(0));
    });
  }
}
