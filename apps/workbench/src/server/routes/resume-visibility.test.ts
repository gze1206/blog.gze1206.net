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
