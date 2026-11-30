import { describe, expect, it } from 'vitest';
import { experienceSchema, portfolioSchema } from './index.ts';

const project = { title: 'T', summary: 'S', stack: ['TS'] };
const career = {
  organization: '회사',
  role: '개발',
  period: '2025.05 – 2025.09',
  endDate: '2025-09-01',
  highlights: ['일'],
  visible: true,
};

describe('NOR-259 요약·상세 필드', () => {
  it('NOR-259 AC-1: 포트폴리오는 tagline·team·achievement 를 받고 빈 문자열은 거부한다', () => {
    expect(portfolioSchema.safeParse(project).success).toBe(true);
    const full = portfolioSchema.safeParse({
      ...project,
      tagline: '한 줄',
      team: '1인 개발',
      achievement: '성과',
      en: { summary: 'S', tagline: 'line', team: 'Solo', achievement: 'result' },
    });
    expect(full.success).toBe(true);
    if (full.success) {
      expect(full.data.team).toBe('1인 개발');
      expect(full.data.en?.achievement).toBe('result');
    }
    for (const key of ['tagline', 'team', 'achievement'])
      expect(portfolioSchema.safeParse({ ...project, [key]: '' }).success, key).toBe(false);
    expect(
      portfolioSchema.safeParse({ ...project, en: { summary: 'S', team: '' } }).success,
    ).toBe(false);
  });

  it('NOR-259 AC-2: 경력은 summary·team·stack·projects 를 받고 잘못된 값은 거부한다', () => {
    expect(experienceSchema.safeParse(career).success).toBe(true);
    const full = experienceSchema.safeParse({
      ...career,
      summary: '한 줄',
      team: '3인',
      stack: ['C#'],
      projects: ['mabinogi-mobile'],
      en: { role: 'Dev', highlights: ['work'], summary: 'line', team: 'Three', stack: ['C#'] },
    });
    expect(full.success).toBe(true);
    if (full.success) expect(full.data.projects).toEqual(['mabinogi-mobile']);
    for (const bad of [
      { summary: '' },
      { team: '' },
      { stack: [''] },
      { projects: ['Not A Slug'] },
      { projects: [''] },
    ])
      expect(experienceSchema.safeParse({ ...career, ...bad }).success, JSON.stringify(bad)).toBe(
        false,
      );
  });
});
