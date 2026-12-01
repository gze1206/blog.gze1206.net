import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string): string => readFileSync(new URL(path, import.meta.url), 'utf8');
const summary = read('./PortfolioSummary.astro');
const detail = read('./ProjectDetail.astro');
const hero = read('./PortfolioHero.astro');
const experience = read('./ExperienceDetail.astro');
const css = read('../styles/global.css');

describe('NOR-280 포트폴리오 본문 링크', () => {
  it('NOR-280 AC-1: 링크 구문은 inline-link 클래스의 a 로 그리고 바깥 주소를 표시한다', () => {
    expect(summary).toContain('class="inline-link"');
    expect(summary).toContain('data-external');
  });

  it('NOR-280 AC-2: inline-link 는 강조색·밑줄·호버·외부 표시를 정의한다', () => {
    const base = /\.inline-link\s*\{([^}]*)\}/u.exec(css)?.[1] ?? '';
    expect(base).toContain('color: var(--theme-accent-strong)');
    expect(base).toContain('text-decoration: underline');
    expect(css).toMatch(/\.inline-link:hover\s*\{/u);
    expect(css).toMatch(/\.inline-link\[data-external\]::after\s*\{/u);
  });

  it('NOR-280 AC-3: 상세 상단 tagline 은 링크로, 카드 전체가 링크인 곳은 글자로 그린다', () => {
    expect(detail).toMatch(/<PortfolioSummary text=\{tagline\}/u);
    expect(hero).not.toContain('<PortfolioSummary');
    expect(experience).not.toContain('<PortfolioSummary');
  });
});
