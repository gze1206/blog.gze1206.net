import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync(new URL('../styles/global.css', import.meta.url), 'utf8');
const hero = readFileSync(new URL('../components/PortfolioHero.astro', import.meta.url), 'utf8');

/** 선택자에 `.portfolio-hero__slide` 가 들어간 규칙의 선언부만 모은다. */
const slideRules = [...css.matchAll(/([^{}]*\.portfolio-hero__slide[^{}]*)\{([^}]*)\}/gu)].map(
  (match) => ({ selector: (match[1] ?? '').trim(), body: match[2] ?? '' }),
);

describe('캐러셀 슬라이드 숨김 구조', () => {
  it('NOR-271 AC-1: 슬라이드 규칙은 visibility 를 쓰지 않는다', () => {
    expect(slideRules.length).toBeGreaterThan(0);
    const offenders = slideRules.filter((rule) => /(^|[;\s])visibility\s*:/u.test(rule.body));
    expect(offenders.map((rule) => rule.selector)).toEqual([]);
  });

  it('NOR-271 AC-1: 비활성 슬라이드는 opacity 와 pointer-events 로 숨긴다', () => {
    const hidden = slideRules.filter((rule) => rule.selector.includes("[aria-hidden='true']"));
    expect(hidden.some((rule) => /opacity\s*:\s*0/u.test(rule.body))).toBe(true);
    expect(hidden.some((rule) => /pointer-events\s*:\s*none/u.test(rule.body))).toBe(true);
  });

  it('NOR-271 AC-1: 스크립트도 슬라이드의 인라인 visibility 를 다루지 않는다', () => {
    expect(hero).not.toMatch(/\.style\.visibility/u);
  });
});
