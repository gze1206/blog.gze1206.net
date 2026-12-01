import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string): string => readFileSync(new URL(path, import.meta.url), 'utf8');
const list = read('../pages/portfolio.astro');
const hero = read('./PortfolioHero.astro');
const css = read('../styles/global.css');
const rule = (selector: string): string =>
  new RegExp(
    `(?:^|\\n)${selector.replaceAll(/[.*+?^${}()|[\]\\]/gu, '\\$&')}\\s*\\{([^}]*)\\}`,
    'u',
  ).exec(css)?.[1] ?? '';

describe('NOR-281 포트폴리오 카드 전체 클릭', () => {
  it('NOR-281 AC-1: 목록 카드 제목과 슬라이드 링크는 조상 전체를 덮는다', () => {
    expect(list).toMatch(/<a\s+class="stretched-link"\s+href=\{localizePath\(lang, `\/portfolio/u);
    expect(hero).toMatch(/class="home-text-link stretched-link"/u);
    const after = rule('.stretched-link::after');
    expect(after).toContain('position: absolute');
    expect(after).toContain('inset: 0');
    expect(rule('.portfolio-card')).toContain('position: relative');
  });

  it('NOR-281 AC-2: 카드 안 다른 상호작용은 덮개 위에 있고 중복 링크는 가려진다', () => {
    expect(css).toMatch(
      /\.portfolio-card :is\(a, button\):not\(\.stretched-link\),[^{]*\{[^}]*z-index: 2/u,
    );
    expect(list).toMatch(/aria-hidden="true"\s+tabindex="-1"/u);
  });

  it('NOR-281 AC-3: 늘어난 링크의 포커스는 카드 전체에 표시한다', () => {
    expect(css).toMatch(/\.portfolio-card:has\(\.stretched-link:focus-visible\)\s*\{[^}]*outline/u);
    expect(css).toMatch(
      /\.portfolio-hero__slide:has\(\.stretched-link:focus-visible\)\s*\{[^}]*outline/u,
    );
    expect(rule('.stretched-link:focus-visible')).toContain('outline: none');
  });

  it('NOR-281 AC-4: 북마크·GitHub 카드 호버는 링크일 때만 있다', () => {
    expect(css).toMatch(/^a\.block-bookmark:hover\s*\{/mu);
    expect(css).toMatch(/^a\.block-github:hover\s*\{/mu);
    expect(css).not.toMatch(/^\.block-bookmark:hover\s*\{/mu);
    expect(css).not.toMatch(/^\.block-github:hover\s*\{/mu);
  });
});
