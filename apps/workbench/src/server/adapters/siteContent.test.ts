import { execFile } from 'node:child_process';
import { mkdtemp, mkdir, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

import { expect, it } from 'vitest';

import { PublicBlogAdapter } from './publicBlog.js';
import { createSiteRoutes } from '../routes/site.js';
import { startHttpsGitServer } from '../../../test/fixtures/httpsGitServer.js';
import { LoopbackTestRemotePolicy } from '../../../test/fixtures/loopbackRemotePolicy.js';

const exec = promisify(execFile);
const CONTENT = 'apps/blog/src/content';
const PROFILE =
  '{\n  "name": "이름",\n  "headline": "직함",\n  "introduction": "소개",\n  "skills": ["C#"]\n}\n';
const SERIES = '{\n  "name": "시리즈",\n  "slug": "a",\n  "description": "설명"\n}\n';

async function git(root: string, ...args: string[]) {
  return (await exec('git', ['-C', root, ...args])).stdout.trim();
}

async function fixture(
  extra: Readonly<Record<string, string>> = {},
  options: { unsafePost?: boolean; omitBroken?: boolean } = {},
) {
  const root = await mkdtemp(path.join(tmpdir(), 'site-content-'));
  const source = path.join(root, 'source');
  const outbox = path.join(root, 'outbox');
  await mkdir(path.join(source, CONTENT, 'series'), { recursive: true });
  await mkdir(path.join(source, CONTENT, 'experience'), { recursive: true });
  await mkdir(path.join(root, 'work'));
  await mkdir(path.join(root, 'workspace'));
  await mkdir(outbox);
  await writeFile(path.join(source, CONTENT, 'profile.json'), PROFILE);
  await writeFile(path.join(source, CONTENT, 'series/a.json'), SERIES);
  if (!options.omitBroken)
    await writeFile(path.join(source, CONTENT, 'experience/broken.json'), '{ not json');
  for (const [relativePath, content] of Object.entries(extra)) {
    await mkdir(path.dirname(path.join(source, CONTENT, relativePath)), { recursive: true });
    await writeFile(path.join(source, CONTENT, relativePath), content);
  }
  if (options.unsafePost) {
    await mkdir(path.join(source, CONTENT, 'posts'), { recursive: true });
    await symlink('../profile.json', path.join(source, CONTENT, 'posts/unsafe.md'));
  }
  await git(source, 'init', '-b', 'main');
  await git(source, 'config', 'user.name', 'Fixture');
  await git(source, 'config', 'user.email', 'fixture@example.test');
  await git(source, 'add', '.');
  await git(source, 'commit', '-m', 'initial');
  const server = await startHttpsGitServer(source);
  const adapter = new PublicBlogAdapter({
    privateRoot: path.join(root, 'workspace'),
    remote: server.remote,
    branch: 'main',
    workBase: path.join(root, 'work'),
    outboxRoot: outbox,
    author: { name: 'Fixture', email: 'fixture@example.test' },
    remotePolicy: new LoopbackTestRemotePolicy(server.certificateAuthority),
  });
  return {
    source,
    outbox,
    adapter: adapter as unknown as Record<string, (...args: unknown[]) => Promise<unknown>>,
    async close() {
      await server.close();
      await rm(root, { recursive: true, force: true });
    },
  };
}

it(
  'NOR-256 AC-1: 실제 프로필 검토와 발행은 잘못된 기술 그룹을 거부한다',
  { timeout: 30000 },
  async () => {
    const f = await fixture();
    try {
      const base = { name: '이름', headline: '직함', introduction: '소개', skills: ['C#'] };
      const invalid = { title: '게임', items: ['개발'], extra: '잘못된 필드' };
      await expect(
        f.adapter['reviewSite']?.({
          collection: 'profile',
          id: 'profile',
          data: { ...base, skillGroups: [invalid] },
        }),
      ).rejects.toThrow();
      const change = {
        collection: 'profile',
        id: 'profile',
        data: { ...base, skillGroups: [{ title: '게임', items: ['개발'] }] },
      };
      const review = (await f.adapter['reviewSite']?.(change)) as { reviewId: string };
      const unsafe = {
        ...change,
        data: {
          ...change.data,
          en: { headline: 'Developer', introduction: 'Intro', skillGroups: [invalid] },
        },
      };
      await expect(
        f.adapter['publishSite']?.(unsafe, { confirmPublish: true, reviewId: review.reviewId }),
      ).rejects.toThrow();
      expect(await readdir(f.outbox)).toEqual([]);
    } finally {
      await f.close();
    }
  },
);

it(
  'NOR-256 AC-2: 기술 그룹과 기존 공개 메타데이터를 발행 산출물에 보존한다',
  { timeout: 30000 },
  async () => {
    const metadata = { source: '기존 공개 메타데이터', revision: 3 };
    const existingEnglish = {
      headline: 'Developer',
      introduction: 'Intro',
      publicNote: '기존 공개 설명',
    };
    const f = await fixture({
      'profile.json': JSON.stringify({
        ...JSON.parse(PROFILE),
        publicMetadata: metadata,
        en: existingEnglish,
      }),
    });
    try {
      const change = {
        collection: 'profile',
        id: 'profile',
        data: {
          name: '이름',
          headline: '직함',
          introduction: '소개',
          skills: ['C#'],
          publicMetadata: metadata,
          skillGroups: [{ title: '게임', items: ['클라이언트 개발'] }],
          en: {
            ...existingEnglish,
            skillGroups: [{ title: 'Games', items: ['Client development'] }],
          },
        },
      };
      const review = (await f.adapter['reviewSite']?.(change)) as {
        reviewId: string;
        diff: string;
      };
      expect(review.diff).toContain('Client development');
      const result = (await f.adapter['publishSite']?.(change, {
        confirmPublish: true,
        reviewId: review.reviewId,
      })) as { exportRef: string; branch: string };
      await git(f.source, 'fetch', path.join(f.outbox, result.exportRef), result.branch);
      const exported = JSON.parse(
        await git(f.source, 'show', `FETCH_HEAD:${CONTENT}/profile.json`),
      ) as {
        skillGroups: unknown;
        publicMetadata: unknown;
        en: { skillGroups: unknown; publicNote: unknown };
      };
      expect(exported.skillGroups).toEqual(change.data.skillGroups);
      expect(exported.publicMetadata).toEqual(metadata);
      expect(exported.en.publicNote).toEqual(existingEnglish.publicNote);
      expect(exported.en.skillGroups).toEqual(change.data.en.skillGroups);
    } finally {
      await f.close();
    }
  },
);

it(
  'NOR-208 AC-3: main 의 사이트 콘텐츠를 읽고, 읽지 못한 파일은 문제로 돌려준다',
  { timeout: 30000 },
  async () => {
    const f = await fixture();
    try {
      expect(f.adapter).toHaveProperty('listSite');
      const listed = (await f.adapter['listSite']?.()) as {
        entries: { collection: string; id: string; data: unknown }[];
        problems: { path: string }[];
      };
      expect(listed.entries).toMatchObject([
        { collection: 'profile', id: 'profile', data: JSON.parse(PROFILE) },
        { collection: 'series', id: 'a', data: JSON.parse(SERIES) },
      ]);
      expect(listed.problems.map((problem) => problem.path)).toEqual([
        `${CONTENT}/experience/broken.json`,
      ]);
    } finally {
      await f.close();
    }
  },
);

it(
  'NOR-208 AC-4·5: 검토한 변경을 커밋으로 만들어 outbox 에 남긴다',
  { timeout: 30000 },
  async () => {
    const f = await fixture();
    try {
      expect(f.adapter).toHaveProperty('reviewSite');
      const change = {
        collection: 'series',
        id: 'a',
        data: { name: '시리즈', slug: 'a', description: '새 설명' },
      };
      const review = (await f.adapter['reviewSite']?.(change)) as {
        reviewId: string;
        branch: string;
        diff: string;
        kind: string;
        targetPath: string;
      };
      expect(review.kind).toBe('write');
      expect(review.branch).toBe('content/site-series-a');
      expect(review.targetPath).toBe(`${CONTENT}/series/a.json`);
      expect(review.diff).toContain('+  "description": "새 설명"');
      const result = (await f.adapter['publishSite']?.(change, {
        confirmPublish: true,
        reviewId: review.reviewId,
      })) as { outboxRef: string; branch: string };
      expect(result.branch).toBe('content/site-series-a');
      const manifest = JSON.parse(
        await readFile(path.join(f.outbox, result.outboxRef), 'utf8'),
      ) as {
        targetPath: string;
      };
      expect(manifest.targetPath).toBe(`${CONTENT}/series/a.json`);
      expect((await readdir(f.outbox)).some((name) => name.startsWith('site-series-a-'))).toBe(
        true,
      );
    } finally {
      await f.close();
    }
  },
);

it('NOR-208 AC-5: 검토 뒤 입력이 바뀌면 발행하지 않는다', { timeout: 30000 }, async () => {
  const f = await fixture();
  try {
    expect(f.adapter).toHaveProperty('reviewSite');
    const change = { collection: 'series', id: 'a', delete: true };
    const review = (await f.adapter['reviewSite']?.(change)) as { reviewId: string; kind: string };
    expect(review.kind).toBe('delete');
    await expect(
      f.adapter['publishSite']?.(
        { collection: 'series', id: 'a', data: { name: 'x', slug: 'a', description: 'y' } },
        { confirmPublish: true, reviewId: review.reviewId },
      ),
    ).rejects.toThrow();
    expect(await readdir(f.outbox)).toEqual([]);
  } finally {
    await f.close();
  }
});

it(
  'NOR-208 AC-9: 편집을 시작한 뒤 main 이 바뀌었거나 새 항목이 이미 있으면 검토를 거절한다',
  { timeout: 30000 },
  async () => {
    const f = await fixture();
    try {
      const listed = (await f.adapter['listSite']?.()) as {
        entries: { id: string; hash?: string }[];
      };
      const series = listed.entries.find((entry) => entry.id === 'a');
      expect(series).toHaveProperty('hash');
      expect(series?.hash).toMatch(/^[0-9a-f]{64}$/u);
      const data = { name: '시리즈', slug: 'a', description: '새 설명' };
      await expect(
        f.adapter['reviewSite']?.({
          collection: 'series',
          id: 'a',
          data,
          baseHash: 'f'.repeat(64),
        }),
      ).rejects.toThrow('site content changed on main');
      await expect(
        f.adapter['reviewSite']?.({ collection: 'series', id: 'a', data, baseHash: null }),
      ).rejects.toThrow('site content changed on main');
      const review = (await f.adapter['reviewSite']?.({
        collection: 'series',
        id: 'a',
        data,
        baseHash: series?.hash,
      })) as { kind: string };
      expect(review.kind).toBe('write');
    } finally {
      await f.close();
    }
  },
);

it(
  'NOR-208 AC-9: 같은 검토를 동시에 두 번 확정하면 하나만 발행한다',
  { timeout: 30000 },
  async () => {
    const f = await fixture();
    try {
      const change = {
        collection: 'series',
        id: 'a',
        data: { name: '시리즈', slug: 'a', description: '동시' },
      };
      const review = (await f.adapter['reviewSite']?.(change)) as { reviewId: string };
      const confirm = { confirmPublish: true, reviewId: review.reviewId };
      const results = await Promise.allSettled([
        f.adapter['publishSite']?.(change, confirm),
        f.adapter['publishSite']?.(change, confirm),
      ]);
      expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
      expect((await readdir(f.outbox)).filter((name) => name.endsWith('.json'))).toHaveLength(1);
    } finally {
      await f.close();
    }
  },
);

it(
  'NOR-235 AC-1, NOR-235 AC-2: 글이 가리키는 시리즈는 지우지 못하고, 아무도 쓰지 않는 시리즈는 지운다',
  { timeout: 30000 },
  async () => {
    const f = await fixture({
      'posts/uses-a.mdoc': "---\ntitle: 'x'\nseries: 'a'\nseriesOrder: 1\ndraft: true\n---\n본문\n",
      'series/b.json': SERIES.replace('"a"', '"b"'),
    });
    try {
      const rejected = f.adapter['reviewSite']?.({ collection: 'series', id: 'a', delete: true });
      await expect(rejected).rejects.toMatchObject({
        status: 400,
        issues: [expect.objectContaining({ path: `${CONTENT}/posts/uses-a.mdoc` })],
      });
      expect(await readdir(f.outbox)).toEqual([]);
      const review = (await f.adapter['reviewSite']?.({
        collection: 'series',
        id: 'b',
        delete: true,
      })) as { kind: string };
      expect(review.kind).toBe('delete');
    } finally {
      await f.close();
    }
  },
);

it(
  'NOR-208 AC-11: 공개 main 글에서 시리즈별 최신 발행일만 계산한다',
  { timeout: 30000 },
  async () => {
    const post = (series: string, date: string, draft = false) =>
      `---\ntitle: Example\ndescription: Example\nslug: example\ncategory: tech\ntags: [test]\nseries: ${series}\nseriesOrder: 1\npublishedAt: ${date}\nupdatedAt: 2026-01-01\ndraft: ${draft}\n---\nbody\n`;
    const f = await fixture({
      'posts/old.md': post('a', '2024-01-01'),
      'posts/new.md': post('a', '2025-01-01T12:00:00Z'),
      'posts/draft.md': post('a', '2029-01-01', true),
      'posts/bad.md': post('a', '2030-02-30T03:00:00Z'),
      'posts/en/latest.md': post('b', '2026-02-01'),
    });
    try {
      const listed = (await f.adapter['listSite']?.()) as {
        seriesActivity: Record<string, string>;
      };
      expect(listed.seriesActivity).toEqual({ a: '2025-01-01T12:00:00Z', b: '2026-02-01' });
    } finally {
      await f.close();
    }
  },
);

it(
  'NOR-208 AC-11: 안전 정책이 거부한 글은 건너뛰고 사이트와 두 PDF를 제공한다',
  { timeout: 60000 },
  async () => {
    const post = `---\ntitle: Normal\ndescription: Example\nslug: normal\ncategory: tech\ntags: [test]\nseries: a\nseriesOrder: 1\npublishedAt: 2025-01-01\nupdatedAt: 2025-01-01\n---\nbody\n`;
    const f = await fixture({ 'posts/normal.md': post }, { unsafePost: true, omitBroken: true });
    try {
      const routes = createSiteRoutes(
        f.adapter as unknown as Parameters<typeof createSiteRoutes>[0],
      );
      const listing = await routes.request('/api/site');
      expect(listing.status).toBe(200);
      expect(await listing.json()).toMatchObject({
        seriesActivity: { a: '2025-01-01' },
        problems: [],
      });
      for (const [suffix, disposition] of [
        ['', 'inline'],
        ['?download=1', 'attachment'],
      ] as const) {
        const pdf = await routes.request(`/api/site/resume.pdf${suffix}`);
        expect(pdf.status).toBe(200);
        expect(pdf.headers.get('content-disposition')).toContain(disposition);
        expect(pdf.headers.get('content-type')).toContain('application/pdf');
      }
    } finally {
      await f.close();
    }
  },
);
