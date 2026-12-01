import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { slideFrames } from './carousel-motion';
import { MOTION, matchMorphItem, pathKey, revealDelay } from './motion';

const css = readFileSync(new URL('../styles/global.css', import.meta.url), 'utf8');

const token = (name: string) =>
  new RegExp(`${name}:\\s*([^;]+);`, 'u').exec(css)?.[1]?.trim().replace(/\s+/gu, ' ');

describe('모션 토큰', () => {
  it('NOR-267 AC-1: 토큰 8개가 global.css 에 있고 motion.ts 와 값이 같다', () => {
    const expected: Record<string, string> = {
      '--motion-duration-fast': `${MOTION.duration.fast}ms`,
      '--motion-duration-base': `${MOTION.duration.base}ms`,
      '--motion-duration-slow': `${MOTION.duration.slow}ms`,
      '--motion-ease-standard': MOTION.ease.standard,
      '--motion-ease-emphasized': MOTION.ease.emphasized,
      '--motion-ease-exit': MOTION.ease.exit,
      '--motion-distance-sm': `${MOTION.distance.sm}px`,
      '--motion-distance-md': `${MOTION.distance.md}px`,
    };
    for (const [name, value] of Object.entries(expected)) {
      expect(token(name), name).toBe(value);
    }
  });

  it('NOR-267 AC-1: 캐러셀은 같은 토큰을 쓴다', () => {
    const frames = slideFrames({ direction: 'next', offset: 0, width: 400, reduced: false });
    expect(frames.timing.slide.duration).toBe(MOTION.duration.slow);
    expect(frames.timing.slide.easing).toBe(MOTION.ease.emphasized);
    expect(frames.body[0]).toMatchObject({ transform: `translateX(${MOTION.distance.md}px)` });
  });

  it('NOR-267 AC-1: 지속 시간은 짧음 < 보통 < 김 순서이고 캐러셀 범위(300~500ms)에 김이 든다', () => {
    expect(MOTION.duration.fast).toBeLessThan(MOTION.duration.base);
    expect(MOTION.duration.base).toBeLessThan(MOTION.duration.slow);
    expect(MOTION.duration.slow).toBeGreaterThanOrEqual(300);
    expect(MOTION.duration.slow).toBeLessThanOrEqual(500);
  });
});

describe('pathKey', () => {
  it('NOR-267 AC-2: 끝 슬래시·쿼리·해시를 떼고 같은 경로는 같은 키가 된다', () => {
    expect(pathKey('/portfolio/')).toBe('/portfolio');
    expect(pathKey('/portfolio?x=1#top')).toBe('/portfolio');
    expect(pathKey('https://gze1206.net/portfolio/abc/')).toBe('/portfolio/abc');
    expect(pathKey('/')).toBe('/');
    expect(pathKey('')).toBe('/');
    expect(pathKey('/en/portfolio/abc')).not.toBe(pathKey('/portfolio/abc'));
  });
});

describe('matchMorphItem', () => {
  const items = [{ href: '/portfolio/a' }, { href: '/portfolio/b/' }, { href: '/blog/c' }];

  it('NOR-267 AC-3: 목적지와 같은 href 의 항목 하나를 찾는다', () => {
    expect(matchMorphItem(items, 'https://gze1206.net/portfolio/a', pathKey)).toBe(items[0]);
    expect(matchMorphItem(items, '/portfolio/b', pathKey)).toBe(items[1]);
    expect(matchMorphItem(items, '/blog/c?ref=1', pathKey)).toBe(items[2]);
  });

  it('NOR-267 AC-3: 없으면 null 이다', () => {
    expect(matchMorphItem(items, '/portfolio/zzz', pathKey)).toBeNull();
    expect(matchMorphItem([], '/portfolio/a', pathKey)).toBeNull();
  });
});

describe('revealDelay', () => {
  it('NOR-267 AC-4: 순서마다 40ms 씩 늘고 160ms 에서 멈춘다', () => {
    expect([0, 1, 2, 3, 4, 5, 20].map(revealDelay)).toEqual([0, 40, 80, 120, 160, 160, 160]);
    expect(revealDelay(-3)).toBe(0);
  });
});

describe('교차 문서 전환 CSS', () => {
  it('NOR-267 AC-5: navigation auto 가 있고 동작 줄이기에서는 none 이다', () => {
    expect(css).toMatch(/@view-transition\s*\{\s*navigation:\s*auto;?\s*\}/u);
    expect(css).toMatch(
      /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{[^@]*?@view-transition\s*\{\s*navigation:\s*none;?\s*\}/u,
    );
  });
});
