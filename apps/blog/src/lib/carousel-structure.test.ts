import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { slideFrames } from './carousel-motion';

const css = readFileSync(new URL('../styles/global.css', import.meta.url), 'utf8');
const hero = readFileSync(new URL('../components/PortfolioHero.astro', import.meta.url), 'utf8');

/** 선택자에 `.portfolio-hero__slide` 가 들어간 규칙의 선언부만 모은다. */
const slideRules = [...css.matchAll(/([^{}]*\.portfolio-hero__slide[^{}]*)\{([^}]*)\}/gu)].map(
  (match) => ({ selector: (match[1] ?? '').trim(), body: match[2] ?? '' }),
);

describe('캐러셀 슬라이드 숨김 구조', () => {
  it('NOR-271 AC-1: 슬라이드 규칙은 상속 속성(visibility·pointer-events)을 바꾸지 않는다', () => {
    expect(slideRules.length).toBeGreaterThan(0);
    const offenders = slideRules.filter((rule) =>
      /(^|[;\s])(visibility|pointer-events)\s*:/u.test(rule.body),
    );
    expect(offenders.map((rule) => rule.selector)).toEqual([]);
  });

  it('NOR-271 AC-1: 비활성 슬라이드는 opacity 0 으로 숨긴다', () => {
    const hidden = slideRules.filter((rule) => rule.selector.includes("[aria-hidden='true']"));
    expect(hidden.some((rule) => /opacity\s*:\s*0\s*(;|$)/u.test(rule.body))).toBe(true);
  });

  it('NOR-271 AC-1: 스크립트도 슬라이드의 인라인 visibility 를 다루지 않는다', () => {
    expect(hero).not.toMatch(/\.style\.visibility/u);
  });

  it('NOR-271 AC-6: 본문 요소에는 애니메이션을 걸지 않는다', () => {
    const frames = slideFrames({ direction: 'next', offset: 0, width: 400, reduced: false });
    expect(frames).not.toHaveProperty('body');
    expect(frames.timing).not.toHaveProperty('body');
    expect(hero).not.toMatch(/bodyOf|portfolio-hero__body'\)/u);
  });
});
