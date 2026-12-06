import { execFile } from 'node:child_process';
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

import { describe, expect, it, vi } from 'vitest';
import { BLOG_LAYOUT } from '@gze1206/content-contract';

import { PublicBlogAdapter } from './publicBlog.js';
import { startHttpsGitServer } from '../../../test/fixtures/httpsGitServer.js';
import { LoopbackTestRemotePolicy } from '../../../test/fixtures/loopbackRemotePolicy.js';

// These cases create repositories and invoke git subprocesses.
vi.setConfig({ testTimeout: 90_000 });

const run = promisify(execFile);
const documentId = 'A'.repeat(43);
const draft = `---
title: Publish safely
kind: public-draft
createdAt: 2026-08-10
updatedAt: 2026-08-12
publicEligible: true
description: Review before commit
slug: safe-publish
category: engineering
tags: ['git']
publishedAt: 2026-08-12
---
# Publish safely

![diagram](images/flow.png)
`;

describe('PublicBlogAdapter', () => {
  it('NOR-195 AC-7: 발행 경로가 블로그 레이아웃을 따른다', async () => {
    const fixture = await createFixture();
    try {
      const adapter = fixture.adapter();
      const asset = await onlyAsset(adapter);
      const review = await adapter.review({ documentId, source: draft, assetIds: [asset.id] });
      const result = await adapter.publish({
        documentId,
        source: draft,
        assetIds: [asset.id],
        confirmPublish: true,
        reviewId: review.reviewId,
      });

      expect(review.reviewId).toMatch(/^[A-Za-z0-9_-]{43}$/u);
      expect(result).toMatchObject({
        branch: 'content/safe-publish',
        targetPath: `${BLOG_LAYOUT.postsDir}/safe-publish.mdoc`,
        baseSha: review.baseHead,
        exportFormat: 'bundle',
        exportRef: expect.stringMatching(/^safe-publish-.*\.bundle$/u),
        outboxRef: expect.stringMatching(/^safe-publish-.*\.json$/u),
      });
      expect(JSON.stringify(result)).not.toContain(fixture.server.remote);
      expect(JSON.stringify(result)).not.toContain(fixture.workBase);
      expect(JSON.stringify(result)).not.toContain(fixture.outboxRoot);
      await expect(git(fixture.sourceRoot, 'rev-list', '--count', 'main')).resolves.toBe('1');

      const consumer = await cloneConsumer(fixture);
      const bundle = path.join(fixture.outboxRoot, result.exportRef);
      await git(consumer, 'bundle', 'verify', bundle);
      await git(consumer, 'fetch', bundle, 'content/safe-publish:content/safe-publish');
      await git(consumer, 'switch', 'content/safe-publish');
      await expect(
        readFile(path.join(consumer, BLOG_LAYOUT.postsDir, 'safe-publish.mdoc'), 'utf8'),
      ).resolves.toContain('![diagram](/assets/posts/safe-publish/images/flow.png)');
      await expect(
        readFile(
          path.join(consumer, BLOG_LAYOUT.publicDir, 'assets/posts/safe-publish/images/flow.png'),
          'utf8',
        ),
      ).resolves.toBe('approved-image');
      await expect(git(consumer, 'log', '-1', '--format=%an <%ae>|%cn <%ce>')).resolves.toBe(
        'Publish Bot <publish@example.test>|Publish Bot <publish@example.test>',
      );
      await expect(readdir(fixture.workBase)).resolves.toEqual([]);
    } finally {
      await fixture.close();
    }
  });

  it('falls back to format-patch and produces an applyable artifact', async () => {
    const fixture = await createFixture();
    try {
      const adapter = fixture.adapter('format-patch');
      const asset = await onlyAsset(adapter);
      const review = await adapter.review({ documentId, source: draft, assetIds: [asset.id] });
      const result = await adapter.publish({
        documentId,
        source: draft,
        assetIds: [asset.id],
        confirmPublish: true,
        reviewId: review.reviewId,
      });

      expect(result).toMatchObject({
        exportFormat: 'format-patch',
        exportRef: expect.stringMatching(/^safe-publish-.*\.patch$/u),
      });
      const consumer = await cloneConsumer(fixture);
      await git(consumer, 'switch', '-c', 'content/safe-publish', result.baseSha);
      await git(consumer, 'am', path.join(fixture.outboxRoot, result.exportRef));
      await expect(
        readFile(path.join(consumer, BLOG_LAYOUT.postsDir, 'safe-publish.mdoc'), 'utf8'),
      ).resolves.toContain('slug: safe-publish');
    } finally {
      await fixture.close();
    }
  });

  it('rejects a changed draft as stale and removes its review clone', async () => {
    const fixture = await createFixture();
    try {
      const adapter = fixture.adapter();
      const asset = await onlyAsset(adapter);
      const review = await adapter.review({ documentId, source: draft, assetIds: [asset.id] });

      await expect(
        adapter.publish({
          documentId,
          source: draft.replace('# Publish safely', '# Changed'),
          assetIds: [asset.id],
          confirmPublish: true,
          reviewId: review.reviewId,
        }),
      ).rejects.toThrow(/stale/u);
      await expect(readdir(fixture.workBase)).resolves.toEqual([]);
      await expect(readdir(fixture.outboxRoot)).resolves.toEqual([]);
    } finally {
      await fixture.close();
    }
  });

  it('removes a review clone when confirm-time draft validation fails', async () => {
    const fixture = await createFixture();
    try {
      const adapter = fixture.adapter();
      const asset = await onlyAsset(adapter);
      const review = await adapter.review({ documentId, source: draft, assetIds: [asset.id] });

      await expect(
        adapter.publish({
          documentId,
          source: `${draft}\n![unapproved](images/not-approved.png)\n`,
          assetIds: [asset.id],
          confirmPublish: true,
          reviewId: review.reviewId,
        }),
      ).rejects.toThrow(/unresolved asset reference/u);
      await expect(readdir(fixture.workBase)).resolves.toEqual([]);
      await expect(readdir(fixture.outboxRoot)).resolves.toEqual([]);
    } finally {
      await fixture.close();
    }
  });

  it('does not create a commit or outbox artifact without explicit author identity', async () => {
    const fixture = await createFixture();
    try {
      const adapter = fixture.adapter(undefined, { name: '', email: '' });
      const asset = await onlyAsset(adapter);
      const review = await adapter.review({ documentId, source: draft, assetIds: [asset.id] });
      await expect(
        adapter.publish({
          documentId,
          source: draft,
          assetIds: [asset.id],
          confirmPublish: true,
          reviewId: review.reviewId,
        }),
      ).rejects.toThrow(/identity/u);
      await expect(readdir(fixture.outboxRoot)).resolves.toEqual([]);
      await expect(readdir(fixture.workBase)).resolves.toEqual([]);
    } finally {
      await fixture.close();
    }
  });
});

async function createFixture(seedPosts: Readonly<Record<string, string>> = {}) {
  const root = await mkdtemp(path.join(tmpdir(), 'ephemeral-public-blog-'));
  const sourceRoot = path.join(root, 'source');
  const privateRoot = path.join(root, 'workspace');
  const workBase = path.join(root, 'work');
  const outboxRoot = path.join(root, 'outbox');
  await mkdir(path.join(sourceRoot, BLOG_LAYOUT.postsDir), { recursive: true });
  await mkdir(path.join(privateRoot, 'assets/public', documentId, 'images'), { recursive: true });
  await mkdir(workBase);
  await mkdir(outboxRoot);
  await writeFile(path.join(sourceRoot, 'README.md'), 'public blog\n');
  await writeFile(
    path.join(privateRoot, 'assets/public', documentId, 'images/flow.png'),
    'approved-image',
  );
  await git(sourceRoot, 'init', '-b', 'main');
  await git(sourceRoot, 'config', 'user.name', 'Fixture');
  await git(sourceRoot, 'config', 'user.email', 'fixture@example.test');
  await git(sourceRoot, 'add', 'README.md');
  await git(sourceRoot, 'commit', '-m', 'initial');
  // 서버는 시작 시점의 bare clone 을 제공한다. 심을 파일은 그 전에 커밋해야 보인다.
  for (const [relativePath, contents] of Object.entries(seedPosts)) {
    await writeFile(path.join(sourceRoot, relativePath), contents);
  }
  if (Object.keys(seedPosts).length > 0) {
    await git(sourceRoot, 'add', '.');
    await git(sourceRoot, 'commit', '-m', 'seed posts');
  }
  const sourceHead = await git(sourceRoot, 'rev-parse', 'HEAD');
  const server = await startHttpsGitServer(sourceRoot);
  return {
    sourceRoot,
    sourceHead,
    privateRoot,
    workBase,
    outboxRoot,
    server,
    adapter: (
      forceExportFormat?: 'format-patch',
      author: { name: string; email: string } = {
        name: 'Publish Bot',
        email: 'publish@example.test',
      },
    ) =>
      new PublicBlogAdapter({
        privateRoot,
        remote: server.remote,
        branch: 'main',
        workBase,
        outboxRoot,
        author,
        remotePolicy: new LoopbackTestRemotePolicy(server.certificateAuthority),
        ...(forceExportFormat === undefined ? {} : { forceExportFormat }),
      }),
    async close() {
      await server.close();
      await rm(root, { recursive: true, force: true });
    },
  };
}

async function onlyAsset(adapter: PublicBlogAdapter) {
  const assets = await adapter.listAssets(documentId);
  const asset = assets[0];
  if (!asset) throw new Error('expected public asset');
  return asset;
}

/*
 * 이 묶음은 진짜 git·TLS 위에서 돈다(로컬 HTTPS fixture). 기본 5초로는 다른 파일과 함께 돌
 * 때 아슬아슬해 실제로 한 번 흔들렸다. 느린 것을 감추지 말고 시간을 명시한다.
 */
describe('PublicBlogAdapter 가져오기', { timeout: 30_000 }, () => {
  it('글과 그 시점의 커밋을 함께 읽고, 임시 clone 을 남기지 않는다', async () => {
    const fixture = await createFixture({
      [`${BLOG_LAYOUT.postsDir}/alpha.mdoc`]: `---\ntitle: 알파\nslug: alpha\ncategory: Programming\nupdatedAt: 2026-08-01\ndraft: false\n---\n\n본문\n`,
      [`${BLOG_LAYOUT.postsDir}/beta.mdoc`]: `---\ntitle: 베타\nslug: beta\ncategory: Programming\nupdatedAt: 2026-08-02\ndraft: true\n---\n\n본문\n`,
      // 프론트매터가 깨진 글도 목록에서 빼지 않는다 — 사라지면 블로그에 없는 글로 오해한다.
      [`${BLOG_LAYOUT.postsDir}/broken.mdoc`]: `---\ntitle: [깨진\n---\n\n본문\n`,
    });

    const result = await fixture.adapter().listImportablePosts();

    expect(result.commit).toBe(fixture.sourceHead);
    expect(result.posts.map((post) => post.slug)).toEqual(['alpha', 'beta', 'broken']);
    // draft 상태를 그대로 보여 줘야 무엇을 가져올지 판단할 수 있다.
    expect(result.posts.map((post) => post.draft)).toEqual([false, true, false]);
    expect(result.posts[0]?.repoPath).toBe(`${BLOG_LAYOUT.postsDir}/alpha.mdoc`);
    // 읽기만 했으므로 세션으로 남길 이유가 없다.
    expect(await readdir(fixture.workBase)).toEqual([]);
  });
});

async function cloneConsumer(fixture: Awaited<ReturnType<typeof createFixture>>): Promise<string> {
  const consumer = path.join(path.dirname(fixture.sourceRoot), `consumer-${Date.now()}`);
  await git(
    '',
    '-c',
    `http.sslCAInfo=${fixture.server.certificateAuthority}`,
    'clone',
    fixture.server.remote,
    consumer,
  );
  // 이 clone 은 "사람이 산출물을 받아 적용하는 자리"를 흉내 낸다. `git am` 은 committer
  // identity 를 요구하므로 저장소 안에 직접 심는다 — 테스트가 실행하는 기계의 전역 git
  // 설정에 기대면 개발자 머신에서는 통과하고 깨끗한 CI 러너에서는 실패한다.
  await git(consumer, 'config', 'user.name', 'Consumer');
  await git(consumer, 'config', 'user.email', 'consumer@example.test');
  return consumer;
}

async function git(root: string, ...args: string[]): Promise<string> {
  const gitArgs = root === '' ? args : ['-C', root, ...args];
  const { stdout } = await run('git', gitArgs, { encoding: 'utf8', maxBuffer: 20_000_000 });
  return stdout.trim();
}

describe('NOR-196 책 내보내기', { timeout: 30_000 }, () => {
  it('NOR-214 AC-2: 한글 id 책의 산출물·브랜치 이름은 ASCII 다', async () => {
    const fixture = await createFixture();
    try {
      await mkdir(path.join(fixture.privateRoot, 'books'), { recursive: true });
      await writeFile(
        path.join(fixture.privateRoot, 'books/니체의-초월자.md'),
        '---\ntitle: 니체의 초월자\nkind: book\ncreatedAt: 2026-01-01\nupdatedAt: 2026-01-01\nauthors: [니체]\nstatus: finished\nformat: paper\nsource: purchase\n---\n',
      );
      const adapter = fixture.adapter();
      const review = await Reflect.apply(Reflect.get(adapter, 'reviewBook'), adapter, [
        '니체의-초월자',
      ]);
      expect(review.branch).toMatch(/^content\/[A-Za-z0-9._-]+$/u);
      const result = await Reflect.apply(Reflect.get(adapter, 'publishBook'), adapter, [
        '니체의-초월자',
        { confirmPublish: true, reviewId: review.reviewId },
      ]);
      expect(result.outboxRef).toMatch(/^[A-Za-z0-9][A-Za-z0-9._-]*\.json$/u);
    } finally {
      await fixture.close();
    }
  });

  it('NOR-212 AC-1: 파일 이름과 다른 ISBN·제목을 가진 책도 파일 이름으로 내보낸다', async () => {
    const fixture = await createFixture();
    try {
      await mkdir(path.join(fixture.privateRoot, 'books'), { recursive: true });
      await writeFile(
        path.join(fixture.privateRoot, 'books/니체의-초월자.md'),
        '---\ntitle: 니체의 초월자 (개정)\nkind: book\ncreatedAt: 2026-01-01\nupdatedAt: 2026-01-01\nauthors: [니체]\nisbn13: "9791192559100"\nstatus: finished\nformat: paper\nsource: purchase\n---\n',
      );
      const adapter = fixture.adapter();
      const pending = Reflect.apply(Reflect.get(adapter, 'reviewBook'), adapter, ['니체의-초월자']);
      await expect(pending).resolves.toMatchObject({
        targetPath: `${BLOG_LAYOUT.booksDir}/니체의-초월자.json`,
        diff: expect.stringContaining('니체의 초월자 (개정)'),
      });
    } finally {
      await fixture.close();
    }
  });

  it('NOR-196 AC-13: 책 내보내기 검토는 diff 를 돌려주고 확정하면 책 JSON 과 표지를 커밋한다', async () => {
    const fixture = await createFixture();
    try {
      await mkdir(path.join(fixture.privateRoot, 'books'), { recursive: true });
      await mkdir(path.join(fixture.privateRoot, 'assets/books'), { recursive: true });
      await writeFile(
        path.join(fixture.privateRoot, 'books/책.md'),
        '---\ntitle: 책\nkind: book\ncreatedAt: 2026-01-01\nupdatedAt: 2026-01-01\nauthors: [저자]\nstatus: reading\nformat: paper\nsource: purchase\ncover: assets/books/cover.png\n---\n',
      );
      const png = Buffer.from(
        '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489',
        'hex',
      );
      await writeFile(path.join(fixture.privateRoot, 'assets/books/cover.png'), png);
      const adapter = fixture.adapter();
      expect(adapter).toHaveProperty('reviewBook');
      expect(adapter).toHaveProperty('publishBook');
      const review = await Reflect.apply(Reflect.get(adapter, 'reviewBook'), adapter, ['책']);
      expect(review.diff).toContain('"title": "책"');
      const result = await Reflect.apply(Reflect.get(adapter, 'publishBook'), adapter, [
        '책',
        { confirmPublish: true, reviewId: review.reviewId },
      ]);
      const consumer = await cloneConsumer(fixture);
      await git(
        consumer,
        'fetch',
        path.join(fixture.outboxRoot, result.exportRef),
        `${result.branch}:${result.branch}`,
      );
      await git(consumer, 'switch', result.branch);
      expect(
        JSON.parse(await readFile(path.join(consumer, BLOG_LAYOUT.booksDir, '책.json'), 'utf8'))
          .title,
      ).toBe('책');
      expect(await readFile(path.join(consumer, BLOG_LAYOUT.bookCoversDir, '책.png'))).toEqual(png);
    } finally {
      await fixture.close();
    }
  });
});

it('NOR-196 AC-12: 발행 검토 응답에 인용 길이와 경고가 있다', { timeout: 30_000 }, async () => {
  const fixture = await createFixture();
  try {
    await mkdir(path.join(fixture.privateRoot, 'books'), { recursive: true });
    const text = '가'.repeat(501);
    const id = '01ARZ3NDEKTSV4RRFFQ69G5FAV';
    const source = `---\ntitle: 책\nkind: book\ncreatedAt: 2026-01-01\nupdatedAt: 2026-01-01\nauthors: [저자]\nstatus: reading\nexcerpts:\n  - id: ${id}\n    text: ${text}\n    public: true\n---\n`;
    await writeFile(path.join(fixture.privateRoot, 'books/책.md'), source);
    const quoteDraft = draft.replace(
      '![diagram](images/flow.png)',
      `{% bookquote book="책" excerpt="${id}" /%}`,
    );
    const review = await fixture.adapter().review({ documentId, source: quoteDraft, assetIds: [] });
    expect(review.quotes).toMatchObject([{ book: '책', length: 501, bookPublicTotal: 501 }]);
    expect(review.warnings).toHaveLength(1);
    expect(review.diff).toContain(text);
    await writeFile(
      path.join(fixture.privateRoot, 'books/책.md'),
      source.replace(text, 'file://private'),
    );
    await expect(
      fixture.adapter().review({ documentId, source: quoteDraft, assetIds: [] }),
    ).rejects.toThrow('private leak');
  } finally {
    await fixture.close();
  }
});

const seedPost = (slug: string, front: string) =>
  `---\ntitle: '${slug}'\ndescription: 'd'\nslug: '${slug}'\n${front}\npublishedAt: 2026-01-01\nupdatedAt: 2026-01-01\n---\n본문\n`;
const plainDraft = (front: string) =>
  draft
    .replace("category: engineering\ntags: ['git']\n", `${front}\n`)
    .replace('![diagram](images/flow.png)\n', '본문\n');

describe('NOR-237 발행 검토의 참조와 분류', { timeout: 30_000 }, () => {
  it('NOR-237 AC-4: main 에 없는 시리즈를 가리키는 글은 거절한다', async () => {
    const fixture = await createFixture({
      [`${BLOG_LAYOUT.postsDir}/old.mdoc`]: seedPost(
        'old',
        "category: 'engineering'\ntags: ['git']",
      ),
    });
    try {
      const source = plainDraft(
        "category: engineering\ntags: ['git']\nseries: missing-series\nseriesOrder: 1",
      );
      await expect(fixture.adapter().review({ documentId, source, assetIds: [] })).rejects.toThrow(
        'missing-series',
      );
    } finally {
      await fixture.close();
    }
  });

  it('NOR-237 AC-5: 새 카테고리·태그와 대소문자만 다른 태그를 경고한다', async () => {
    const fixture = await createFixture({
      [`${BLOG_LAYOUT.postsDir}/old.mdoc`]: seedPost(
        'old',
        "category: 'engineering'\ntags: ['Git']",
      ),
      [`${BLOG_LAYOUT.postsDir}/hidden.mdoc`]: seedPost(
        'hidden',
        "category: 'secret'\ntags: ['hidden-tag']\ndraft: true",
      ),
    });
    try {
      const same = await fixture.adapter().review({
        documentId,
        source: plainDraft("category: engineering\ntags: ['Git']"),
        assetIds: [],
      });
      expect(same.warnings).toEqual([]);
      const review = await fixture.adapter().review({
        documentId,
        source: plainDraft("category: secret\ntags: ['git', 'hidden-tag']"),
        assetIds: [],
      });
      expect(review.warnings).toEqual([
        expect.stringContaining("새 카테고리 'secret'"),
        expect.stringContaining("'git'"),
        expect.stringContaining("새 태그 'hidden-tag'"),
      ]);
      expect(review.warnings?.[1]).toContain("'Git'");
    } finally {
      await fixture.close();
    }
  });

  it('NOR-237 AC-6: 책의 relatedPost 는 main 의 공개 글이어야 한다', async () => {
    const fixture = await createFixture({
      [`${BLOG_LAYOUT.postsDir}/old.mdoc`]: seedPost('old', "category: 'c'\ntags: ['t']"),
      [`${BLOG_LAYOUT.postsDir}/hidden.mdoc`]: seedPost(
        'hidden',
        "category: 'c'\ntags: ['t']\ndraft: true",
      ),
    });
    try {
      await mkdir(path.join(fixture.privateRoot, 'books'), { recursive: true });
      const book = (related: string) =>
        writeFile(
          path.join(fixture.privateRoot, 'books/책.md'),
          `---\ntitle: 책\nkind: book\ncreatedAt: 2026-01-01\nupdatedAt: 2026-01-01\nauthors: [저자]\nstatus: finished\nformat: paper\nsource: purchase\nrelatedPost: ${related}\n---\n`,
        );
      const adapter = fixture.adapter();
      const reviewBook = (id: string) =>
        Reflect.apply(Reflect.get(adapter, 'reviewBook'), adapter, [id]) as Promise<unknown>;
      await book('old');
      await expect(reviewBook('책')).resolves.toMatchObject({ kind: 'write' });
      await book('hidden');
      await expect(reviewBook('책')).rejects.toThrow('hidden');
      await book('missing');
      await expect(reviewBook('책')).rejects.toThrow('missing');
    } finally {
      await fixture.close();
    }
  });
});

it(
  'NOR-252 AC-2: 영어 초안은 posts/en 에 content/en-<slug> 브랜치로 낸다',
  { timeout: 30_000 },
  async () => {
    const fixture = await createFixture();
    try {
      const source = plainDraft("category: engineering\ntags: ['git']\nlang: en");
      const review = await fixture.adapter().review({ documentId, source, assetIds: [] });
      expect(review.targetPath).toBe(`${BLOG_LAYOUT.postsDir}/en/safe-publish.mdoc`);
      expect(review.branch).toBe('content/en-safe-publish');
      expect(review.diff).toContain('lang: en');
    } finally {
      await fixture.close();
    }
  },
);
