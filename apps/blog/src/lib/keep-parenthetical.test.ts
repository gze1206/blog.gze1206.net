import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { keepParenthetical } from './keep-parenthetical';

const NBSP = ' ';
const read = (path: string): string => readFileSync(new URL(path, import.meta.url), 'utf8');

describe('NOR-282 괄호 덧말', () => {
  it('NOR-282 AC-1: 20자 이하 괄호 안 공백만 줄바꿈 없는 공백으로 바꾼다', () => {
    expect(keepParenthetical('1인 기획·개발(AI 코딩 에이전트 활용)')).toBe(
      `1인 기획·개발(AI${NBSP}코딩${NBSP}에이전트${NBSP}활용)`,
    );
    expect(keepParenthetical('Solo design and development (with AI coding agents)')).toBe(
      `Solo design and development (with${NBSP}AI${NBSP}coding${NBSP}agents)`,
    );
    expect(keepParenthetical('Solo (AI coding agents)')).toBe(
      `Solo (AI${NBSP}coding${NBSP}agents)`,
    );
  });

  it('NOR-282 AC-1: 긴 덧말·짝 없는 괄호·괄호 밖 공백은 그대로 둔다', () => {
    const long = '기획(아주 길게 이어지는 덧말은 통째로 넘기지 않고 평소처럼 줄을 바꾼다)';
    expect(keepParenthetical(long)).toBe(long);
    expect(keepParenthetical('기획(AI 코딩')).toBe('기획(AI 코딩');
    expect(keepParenthetical('가 나 다')).toBe('가 나 다');
  });

  it('NOR-282 AC-3: 메타 패널·카드·히어로가 쓰고 메타 값은 넘치지 않게 한다', () => {
    for (const file of [
      '../components/ProjectDetail.astro',
      '../components/ExperienceDetail.astro',
      '../components/PortfolioHero.astro',
      '../pages/portfolio.astro',
    ]) {
      expect(read(file), file).toContain('keepParenthetical');
    }
    const css = read('../styles/global.css');
    expect(/\.meta-panel__row dd\s*\{([^}]*)\}/u.exec(css)?.[1]).toContain(
      'overflow-wrap: anywhere',
    );
  });
});
