import { describe, expect, it, vi } from 'vitest';

vi.mock('@gze1206/resume-pdf', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@gze1206/resume-pdf')>();
  return {
    ...actual,
    renderResumePdf: async (resume: unknown) => Buffer.from(JSON.stringify(resume)),
  };
});

import { createSiteRoutes } from './site.js';

describe('워크벤치 경력기술서 공개 범위', () => {
  it('동시 PDF 요청은 생성 작업을 공유하되 완료 뒤에는 main을 새로 읽는다', async () => {
    let release: (() => void) | undefined;
    const barrier = new Promise<void>((resolve) => {
      release = resolve;
    });
    let reads = 0;
    const routes = createSiteRoutes({
      listSite: async () => {
        reads += 1;
        await barrier;
        return {
          commit: 'a',
          problems: [],
          entries: [
            {
              collection: 'profile',
              id: 'profile',
              hash: 'x',
              data: { name: '이름', headline: '개발자', introduction: '소개', skills: ['C#'] },
            },
          ],
        };
      },
      reviewSite: async () => {
        throw new Error('unused');
      },
      publishSite: async () => {
        throw new Error('unused');
      },
    });
    const a = routes.request('/api/site/resume.pdf');
    const b = routes.request('/api/site/resume.pdf?download=1');
    await Promise.resolve();
    expect(reads).toBe(1);
    release?.();
    const [first, second] = await Promise.all([a, b]);
    expect(first.headers.get('content-disposition')).toContain('inline');
    expect(second.headers.get('content-disposition')).toContain('attachment');
    expect((await routes.request('/api/site/resume.pdf')).status).toBe(200);
    expect(reads).toBe(2);
  });
  it('공개 표시가 꺼진 경력과 학력을 PDF 생성기에 넘기지 않는다', async () => {
    const profile = { name: '이름', headline: '개발자', introduction: '소개', skills: ['C#'] };
    const experience = (organization: string, visible: boolean, kind?: string) => ({
      organization,
      role: '역할',
      period: '2020.01 – 현재',
      highlights: ['업무'],
      visible,
      ...(kind ? { kind } : {}),
    });
    const routes = createSiteRoutes({
      listSite: async () => ({
        commit: 'a',
        problems: [],
        entries: [
          { collection: 'profile', id: 'profile', hash: 'x', data: profile },
          { collection: 'experience', id: 'shown', hash: 'x', data: experience('공개', true) },
          {
            collection: 'experience',
            id: 'hidden',
            hash: 'x',
            data: experience('숨김 경력', false),
          },
          {
            collection: 'experience',
            id: 'hidden-school',
            hash: 'x',
            data: experience('숨김 학력', false, 'education'),
          },
        ],
      }),
      reviewSite: async () => {
        throw new Error('unused');
      },
      publishSite: async () => {
        throw new Error('unused');
      },
    });
    const response = await routes.request('/api/site/resume.pdf');
    const body = await response.text();
    expect(response.status).toBe(200);
    expect(body).toContain('공개');
    expect(body).not.toContain('숨김 경력');
    expect(body).not.toContain('숨김 학력');
  });
});

it('NOR-257 AC-5: 제출 PDF는 main에서 읽은 프로젝트의 선택을 따르고 미확정 입력은 반영하지 않는다', async () => {
  const profile = { name: '이름', headline: '개발자', introduction: '소개', skills: ['C#'] };
  const entry = (id: string, showInPortfolio: boolean, showInResume: boolean) => ({
    collection: 'portfolio' as const,
    id,
    hash: 'x',
    data: { title: id, summary: '소개', stack: ['C#'], showInPortfolio, showInResume },
  });
  const routes = createSiteRoutes({
    listSite: async () => ({
      commit: 'main',
      problems: [],
      entries: [
        { collection: 'profile', id: 'profile', hash: 'x', data: profile },
        entry('both', true, true),
        entry('portfolio-only', true, false),
        entry('resume-only', false, true),
        entry('neither', false, false),
      ],
    }),
    reviewSite: async () => ({
      reviewId: 'r'.repeat(43),
      baseHead: 'main',
      branch: 'review',
      targetPath: 'project.json',
      diff: 'pending',
      kind: 'write',
    }),
    publishSite: async () => {
      throw new Error('unused');
    },
  });
  const pending = {
    collection: 'portfolio',
    id: 'resume-only',
    data: {
      title: '미확정',
      summary: '소개',
      stack: ['C#'],
      showInPortfolio: false,
      showInResume: false,
    },
  };
  const review = await routes.request('/api/site/review', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(pending),
  });
  expect(review.status).toBe(200);
  const response = await routes.request('/api/site/resume.pdf');
  const body = (await response.json()) as { projects: { id: string }[] };
  expect(response.status).toBe(200);
  expect(body.projects.map(({ id }) => id).sort()).toEqual(['both', 'resume-only']);
});
