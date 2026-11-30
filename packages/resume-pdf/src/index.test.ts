import { expect, it } from 'vitest';
import { makeResume, renderResumePdf } from './index.ts';

it('공개 이력서에서 숨김 표시된 경력을 제거하고 중요도 순서를 적용한다', () => {
  const result = makeResume({
    profile: { name: '가나다', headline: '개발자', introduction: '소개', skills: ['C#'] },
    experiences: [
      {
        id: 'private',
        data: {
          organization: '비공개',
          role: '개발',
          period: '2020.01 – 현재',
          highlights: ['업무'],
          visible: false,
        },
      },
      {
        id: 'public',
        data: {
          organization: '공개',
          role: '개발',
          period: '2021.01 – 현재',
          highlights: ['업무'],
          visible: true,
        },
      },
    ],
    projects: [
      { id: 'less', data: { title: '일반', summary: '요약', stack: ['C#'], priority: 2 } },
      { id: 'first', data: { title: '대표', summary: '요약', stack: ['C#'], priority: 0 } },
    ],
  });
  expect(result.experiences.map(({ id }) => id)).toEqual(['public']);
  expect(result.projects.map(({ id }) => id)).toEqual(['first', 'less']);
});

it('A4 PDF를 생성한다', async () => {
  const data = makeResume({
    profile: { name: '김개발', headline: '개발자', introduction: '소개', skills: ['C#'] },
    experiences: [],
    projects: [],
  });
  const bytes = await renderResumePdf(data);
  expect(bytes.subarray(0, 5).toString()).toBe('%PDF-');
  expect(bytes.length).toBeGreaterThan(1000);
});

it('긴 프로젝트 행을 여러 A4 페이지로 넘기고 링크를 보존한다', async () => {
  const data = makeResume({
    profile: {
      name: '김개발',
      headline: '개발자',
      introduction: '소개',
      skills: ['C#'],
      links: [{ label: '사이트', url: 'https://example.com' }],
    },
    experiences: [],
    projects: [
      {
        id: 'long',
        data: { title: '긴 프로젝트', summary: '긴 설명입니다. '.repeat(500), stack: ['C#'] },
      },
    ],
  });
  const pdf = (await renderResumePdf(data)).toString('latin1');
  expect((pdf.match(/\/Type \/Page\b/g) ?? []).length).toBeGreaterThan(1);
  expect(pdf).toContain('https://example.com');
  expect(pdf).toMatch(/\/MediaBox \[0 0 595\.28 841\.89\]/);
});

it('학력을 경력과 분리하되 순서를 유지한다', () => {
  const data = makeResume({
    profile: { name: '이름', headline: '개발자', introduction: '소개', skills: ['C#'] },
    experiences: [
      {
        id: 'school',
        data: {
          organization: '학교',
          role: '학과',
          period: '2016.03 – 2019.02',
          endDate: '2019-02-01',
          highlights: ['학습'],
          visible: true,
          kind: 'education',
        },
      },
    ],
    projects: [],
  });
  expect(data.education.map(({ id }) => id)).toEqual(['school']);
  expect(data.experiences).toHaveLength(0);
});
