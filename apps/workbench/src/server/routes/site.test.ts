import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import type { PublicBlogPublisher } from '../adapters/publicBlog.js';
import { ServerFileStore } from '../adapters/fileStore.js';
import { createApp } from '../app.js';

const calls: unknown[] = [];
const publisher = {
  async listAssets() {
    return [];
  },
  async review() {
    throw new Error('unused');
  },
  async publish() {
    throw new Error('unused');
  },
  async listSite() {
    return {
      commit: 'a'.repeat(40),
      entries: [
        { collection: 'series', id: 'a', data: { name: 'n', slug: 'a', description: 'd' } },
      ],
      problems: [],
    };
  },
  async reviewSite(change: unknown) {
    calls.push(change);
    return {
      reviewId: 'r'.repeat(43),
      baseHead: 'a'.repeat(40),
      branch: 'content/site-series-a',
      targetPath: 'apps/blog/src/content/series/a.json',
      diff: 'diff',
      kind: 'write',
    };
  },
  async publishSite(change: unknown, confirm: unknown) {
    calls.push({ change, confirm });
    return {
      outboxRef: 'site-series-a.json',
      exportRef: 'site-series-a.bundle',
      exportFormat: 'bundle',
      baseSha: 'a'.repeat(40),
      branch: 'content/site-series-a',
      commit: 'b'.repeat(40),
      targetPath: 'apps/blog/src/content/series/a.json',
    };
  },
} as unknown as PublicBlogPublisher;

async function app() {
  const root = await mkdtemp(path.join(tmpdir(), 'site-api-'));
  return createApp(new ServerFileStore(root), publisher);
}

const post = (body: unknown) => ({
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

it('제출용 PDF는 캐시하지 않고 실제 PDF 파일로 반환한다', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'site-pdf-'));
  const app = createApp(new ServerFileStore(root), {
    ...publisher,
    async listSite() {
      return {
        commit: 'a'.repeat(40),
        problems: [],
        entries: [
          {
            collection: 'profile' as const,
            id: 'profile',
            data: { name: '테스트', headline: '개발자', introduction: '소개', skills: ['C#'] },
            hash: 'a',
          },
        ],
      };
    },
  });
  const response = await app.request('/api/site/resume.pdf?download=1');
  expect(response.status).toBe(200);
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  expect(response.headers.get('content-disposition')).toContain('attachment');
  expect(
    Buffer.from(await response.arrayBuffer())
      .subarray(0, 5)
      .toString(),
  ).toBe('%PDF-');
});

describe('/api/site', () => {
  it('NOR-256 AC-1: 한영 기술 그룹의 미등록 키를 검토와 발행에서 거부한다', async () => {
    const profile = { name: '이름', headline: '직함', introduction: '소개', skills: ['C#'] };
    const group = { title: '기술', items: ['설명'], extra: '허용되지 않음' };
    for (const data of [
      { ...profile, skillGroups: [group] },
      { ...profile, en: { headline: 'Dev', introduction: 'Intro', skillGroups: [group] } },
    ]) {
      for (const endpoint of ['/api/site/review', '/api/site/confirm']) {
        const change = { collection: 'profile', id: 'profile', data };
        const response = await (
          await app()
        ).request(
          endpoint,
          post(
            endpoint.endsWith('/confirm')
              ? { ...change, confirmPublish: true, reviewId: 'r'.repeat(43) }
              : change,
          ),
        );
        expect(response.status).toBe(400);
      }
    }
  });
  it('사례의 미등록 중첩 필드는 공개 검토와 발행에서 거부한다', async () => {
    const work = { title: 't', summary: 's', stack: ['C#'] };
    const item = {
      title: 't',
      situation: 's',
      task: 't',
      action: 'a',
      result: 'r',
      extra: 'must not publish',
    };
    for (const data of [
      { ...work, cases: [item] },
      { ...work, en: { summary: 's', cases: [item] } },
    ]) {
      for (const endpoint of ['/api/site/review', '/api/site/confirm']) {
        const change = { collection: 'portfolio', id: 'work', data };
        const response = await (
          await app()
        ).request(
          endpoint,
          post(
            endpoint.endsWith('/confirm')
              ? { ...change, confirmPublish: true, reviewId: 'r'.repeat(43) }
              : change,
          ),
        );
        expect(response.status).toBe(400);
      }
    }
  });
  it('NOR-208 AC-3: 사이트 콘텐츠 목록을 돌려준다', async () => {
    const response = await (await app()).request('/api/site');
    expect(response.status).toBe(200);
    const body = (await response.json()) as { entries: unknown[] };
    expect(body.entries).toHaveLength(1);
  });

  it('NOR-208 AC-4: 스키마에 맞지 않는 입력은 필드별 오류로 400 을 돌려준다', async () => {
    calls.length = 0;
    const response = await (
      await app()
    ).request(
      '/api/site/review',
      post({ collection: 'series', id: 'a', data: { name: 'n', slug: 'a' } }),
    );
    expect(response.status).toBe(400);
    const body = (await response.json()) as { error: { code: string; issues: { path: string }[] } };
    expect(body.error.code).toBe('invalid_content');
    expect(body.error.issues.map((issue) => issue.path)).toContain('description');
    expect(calls).toEqual([]);
    const badId = await (
      await app()
    ).request(
      '/api/site/review',
      post({ collection: 'series', id: '../x', data: { name: 'n', slug: 'a', description: 'd' } }),
    );
    expect(badId.status).toBe(400);
  });

  it('NOR-208 AC-5: 확정은 confirmPublish: true 와 검토 id 가 있어야 한다', async () => {
    calls.length = 0;
    const change = {
      collection: 'series',
      id: 'a',
      data: { name: 'n', slug: 'a', description: 'd' },
    };
    const review = await (await app()).request('/api/site/review', post(change));
    expect(review.status).toBe(200);
    const rejected = await (
      await app()
    ).request(
      '/api/site/confirm',
      post({ ...change, confirmPublish: false, reviewId: 'r'.repeat(43) }),
    );
    expect(rejected.status).toBe(400);
    const confirmed = await (
      await app()
    ).request(
      '/api/site/confirm',
      post({ ...change, confirmPublish: true, reviewId: 'r'.repeat(43) }),
    );
    expect(confirmed.status).toBe(201);
    expect(calls).toHaveLength(2);
  });
});

describe('/api/site 입력 제한', () => {
  it('NOR-208 AC-9: 256KB 를 넘는 요청 본문은 받지 않는다', async () => {
    calls.length = 0;
    const response = await (
      await app()
    ).request(
      '/api/site/review',
      post({
        collection: 'series',
        id: 'a',
        data: { name: 'n', slug: 'a', description: 'x'.repeat(300 * 1024) },
      }),
    );
    expect(response.status).toBe(413);
    expect(calls).toEqual([]);
  });

  it('NOR-208 AC-9: baseHash 를 검토 요청과 함께 넘긴다', async () => {
    calls.length = 0;
    const response = await (
      await app()
    ).request(
      '/api/site/review',
      post({
        collection: 'series',
        id: 'a',
        data: { name: 'n', slug: 'a', description: 'd' },
        baseHash: 'a'.repeat(64),
      }),
    );
    expect(response.status).toBe(200);
    expect(calls).toEqual([
      {
        collection: 'series',
        id: 'a',
        data: { name: 'n', slug: 'a', description: 'd' },
        baseHash: 'a'.repeat(64),
      },
    ]);
  });
});

it('NOR-208 AC-9: main 이 바뀌어 검토를 거절하면 409 와 이유를 돌려준다', async () => {
  const { SiteReviewError } = await import('../adapters/publicBlog.js');
  const root = await mkdtemp(path.join(tmpdir(), 'site-api-'));
  const stale = {
    ...publisher,
    async reviewSite() {
      throw new SiteReviewError('site content changed on main; reload and edit again', 409);
    },
  } as unknown as PublicBlogPublisher;
  const response = await createApp(new ServerFileStore(root), stale).request(
    '/api/site/review',
    post({ collection: 'series', id: 'a', data: { name: 'n', slug: 'a', description: 'd' } }),
  );
  expect(response.status).toBe(409);
  const body = (await response.json()) as { error: { message: string } };
  expect(body.error.message).toContain('changed on main');
});

it('NOR-219 AC-2: 이미지 올리기와 읽기 경로를 연다', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'site-api-'));
  const images = {
    ...publisher,
    async saveSiteImage(bytes: Uint8Array, name: string) {
      calls.push({ size: bytes.length, name });
      return { src: '/img/portfolio/a-12345678.png', width: 2, height: 3 };
    },
    async readSiteImage(name: string) {
      return name === 'a-12345678.png'
        ? { bytes: Buffer.from('png'), contentType: 'image/png' }
        : null;
    },
  } as unknown as PublicBlogPublisher;
  const app = createApp(new ServerFileStore(root), images);
  calls.length = 0;
  const saved = await app.request('/api/site/images?name=a.png', {
    method: 'POST',
    headers: { 'content-type': 'image/png' },
    body: new Uint8Array([1, 2, 3]),
  });
  expect(saved.status).toBe(201);
  expect(await saved.json()).toEqual({ src: '/img/portfolio/a-12345678.png', width: 2, height: 3 });
  expect(calls).toEqual([{ size: 3, name: 'a.png' }]);
  const read = await app.request('/api/site/images/a-12345678.png');
  expect(read.status).toBe(200);
  expect(read.headers.get('content-type')).toBe('image/png');
  expect((await app.request('/api/site/images/nope.png')).status).toBe(404);
});

it('NOR-220 AC-1: renameFrom 을 검토 요청과 함께 넘긴다', async () => {
  calls.length = 0;
  const response = await (
    await app()
  ).request(
    '/api/site/review',
    post({
      collection: 'portfolio',
      id: 'boss-toss',
      renameFrom: 'blog-v4',
      data: { title: 't', summary: 's', stack: ['a'] },
    }),
  );
  expect(response.status).toBe(200);
  expect(calls).toEqual([
    {
      collection: 'portfolio',
      id: 'boss-toss',
      renameFrom: 'blog-v4',
      data: { title: 't', summary: 's', stack: ['a'] },
    },
  ]);
});

it('NOR-257 AC-3: 수록 설정을 검토와 확정에 그대로 전달한다', async () => {
  calls.length = 0;
  const change = {
    collection: 'portfolio',
    id: 'work',
    data: {
      title: '작업',
      summary: '소개',
      stack: ['C#'],
      showInPortfolio: false,
      showInResume: true,
    },
  };
  const application = await app();
  expect((await application.request('/api/site/review', post(change))).status).toBe(200);
  expect(
    (
      await application.request(
        '/api/site/confirm',
        post({ ...change, confirmPublish: true, reviewId: 'r'.repeat(43) }),
      )
    ).status,
  ).toBe(201);
  expect(calls).toEqual([
    change,
    { change, confirm: { confirmPublish: true, reviewId: 'r'.repeat(43) } },
  ]);
});

it('NOR-257 AC-6: 실제 제출 PDF에서 인코딩된 미수록 상세 링크 주석을 제거한다', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'site-pdf-encoded-'));
  const hidden = 'https://blog.gze1206.net/en/%70ortfolio/h%69dden';
  const external = 'https://example.com/portfolio/hidden';
  const application = createApp(new ServerFileStore(root), {
    ...publisher,
    async listSite() {
      return {
        commit: 'a'.repeat(40),
        problems: [],
        entries: [
          {
            collection: 'profile' as const,
            id: 'profile',
            data: { name: '이름', headline: '개발자', introduction: '소개', skills: ['C#'] },
            hash: 'a',
          },
          {
            collection: 'portfolio' as const,
            id: 'hidden',
            data: {
              title: '작업',
              summary: `[상세](${hidden}) [외부](${external})`,
              stack: ['C#'],
              showInPortfolio: false,
              showInResume: true,
            },
            hash: 'b',
          },
        ],
      };
    },
  });
  const response = await application.request('/api/site/resume.pdf');
  const pdf = Buffer.from(await response.arrayBuffer()).toString('latin1');
  expect(response.status).toBe(200);
  expect(pdf).not.toContain(`/URI (${hidden})`);
  expect(pdf).toContain(`/URI (${external})`);
});
