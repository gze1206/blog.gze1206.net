import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { slideFrames } from './carousel-motion';
import { MOTION, matchMorphItem, pathKey, revealDelay } from './motion';

const css = readFileSync(new URL('../styles/global.css', import.meta.url), 'utf8');

const token = (name: string) =>
  new RegExp(`${name}:\\s*([^;]+);`, 'u')
    .exec(css)?.[1]
    ?.trim()
    .replace(/\s+/gu, ' ')
    .replace(/\(\s+/gu, '(')
    .replace(/\s+\)/gu, ')');

describe('모션 토큰', () => {
  it('NOR-267 AC-1: 토큰이 global.css 에 있고 motion.ts 와 값이 같다', () => {
    const expected: Record<string, string> = {
      '--motion-duration-fast': `${MOTION.duration.fast}ms`,
      '--motion-duration-base': `${MOTION.duration.base}ms`,
      '--motion-duration-slow': `${MOTION.duration.slow}ms`,
      '--motion-duration-exit': `${MOTION.duration.exit}ms`,
      '--motion-ease-standard': MOTION.ease.standard,
      '--motion-ease-emphasized': MOTION.ease.emphasized,
      '--motion-ease-glide': MOTION.ease.glide,
      '--motion-ease-exit': MOTION.ease.exit,
      '--motion-ease-spring': MOTION.ease.spring,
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
  it('NOR-267 AC-4: 순서가 늦을수록 지연이 늘고 어느 지점에서 멈춘다', () => {
    const delays = [0, 1, 2, 3, 4, 5, 6, 20].map(revealDelay);
    expect(delays[0]).toBe(0);
    for (let i = 1; i < delays.length; i += 1) {
      expect(delays[i]).toBeGreaterThanOrEqual(delays[i - 1] ?? 0);
    }
    expect(revealDelay(20)).toBe(revealDelay(6));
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

const source = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
/** 중첩 없는 규칙 `selectors { body }` 를 모두 모은다. */
const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/gu)].map((match) => ({
  selectors: (match[1] ?? '')
    .replace(/\/\*[\s\S]*?\*\//gu, '')
    .split(',')
    .map((item) => item.trim()),
  body: match[2] ?? '',
}));
/** 선택자가 목록에 들어 있는 규칙의 본문. 없으면 빈 문자열이다. */
const ruleBodyOf = (selector: string) =>
  rules
    .filter((rule) => rule.selectors.includes(selector))
    .map((rule) => rule.body)
    .join('\n');
const bezier = (value: string) =>
  /cubic-bezier\(\s*([\d.]+),\s*([\d.-]+),\s*([\d.]+),\s*([\d.-]+)\s*\)/u
    .exec(value)
    ?.slice(1)
    .map(Number) ?? [];

describe('NOR-275 토큰 값', () => {
  it('NOR-275 AC-1: 미세 상호작용은 150~220ms, 이동은 350~550ms 이고 나가는 쪽이 들어오는 쪽보다 짧다', () => {
    expect(MOTION.duration.fast).toBeGreaterThanOrEqual(150);
    expect(MOTION.duration.fast).toBeLessThanOrEqual(220);
    expect(MOTION.duration.slow).toBeGreaterThanOrEqual(350);
    expect(MOTION.duration.slow).toBeLessThanOrEqual(550);
    expect(MOTION.duration.exit).toBeLessThan(MOTION.duration.slow);
    expect(MOTION.duration.exit).toBeLessThanOrEqual(MOTION.duration.base);
    expect(MOTION.duration.base).toBeGreaterThan(MOTION.duration.fast);
  });

  it('NOR-275 AC-2: 이징은 길게 감속하고 모핑 곡선은 천천히 출발하며 닫힘 곡선은 끝이 부드럽다', () => {
    for (const curve of [MOTION.ease.standard, MOTION.ease.emphasized]) {
      const [, y1, , y2] = bezier(curve);
      expect(y1).toBeGreaterThanOrEqual(0.9);
      expect(y2).toBe(1);
    }
    const [, , x2, y2] = bezier(MOTION.ease.exit);
    expect(y2).toBe(1);
    expect(x2).toBeLessThan(1);
    const [, glideY1, glideX2, glideY2] = bezier(MOTION.ease.glide);
    expect(glideY1).toBe(0);
    expect(glideY2).toBe(1);
    expect(glideX2).toBeLessThanOrEqual(0.3);
  });

  it('NOR-275 AC-2: 스프링은 linear() 이고 1 을 넘는 값이 1.05 이하이며 1 로 끝난다', () => {
    const match = /^linear\((.+)\)$/u.exec(MOTION.ease.spring);
    expect(match).not.toBeNull();
    const points = (match?.[1] ?? '').split(',').map(Number);
    expect(points.length).toBeGreaterThan(8);
    expect(Math.max(...points)).toBeGreaterThan(1);
    expect(Math.max(...points)).toBeLessThanOrEqual(1.05);
    expect(points.at(-1)).toBe(1);
    expect(points[0]).toBe(0);
  });
});

describe('NOR-275 스프링 폴백', () => {
  it('NOR-275 AC-2: linear() 를 모르는 브라우저를 위해 @supports not 으로 감속 곡선을 대신 쓴다', () => {
    expect(css).toMatch(
      /@supports\s+not\s*\(transition-timing-function:\s*linear\(0,\s*1\)\)\s*\{\s*:root\s*\{\s*--motion-ease-spring:\s*cubic-bezier\(/u,
    );
  });
});

describe('NOR-275 등장', () => {
  it('NOR-275 AC-3: 지연은 0 에서 시작해 줄지 않고 간격이 일정하지 않으며 상한이 있다', () => {
    const delays = [0, 1, 2, 3, 4, 5, 9].map(revealDelay);
    expect(delays[0]).toBe(0);
    const steps = delays.slice(1).map((delay, i) => delay - (delays[i] ?? 0));
    expect(steps.every((step) => step >= 0)).toBe(true);
    expect(new Set(steps.filter((step) => step > 0)).size).toBeGreaterThan(1);
    expect(Math.max(...delays)).toBeLessThanOrEqual(220);
  });

  it('NOR-275 AC-3: 등장 이동 거리는 12px 이하다', () => {
    expect(MOTION.distance.sm).toBeLessThanOrEqual(12);
  });

  it('NOR-275 AC-8: 등장 전환은 불투명도와 이동의 길이가 다르다', () => {
    // NOR-278: 관찰자 방식(대체)은 불투명도·이동 모두 reveal 길이로 늘렸다.
    const body = ruleBodyOf("[data-reveal='in']");
    expect(body).toMatch(/opacity\s+var\(--motion-duration-reveal\)/u);
    expect(body).toMatch(
      /transform\s+var\(--motion-duration-reveal\)\s+var\(--motion-ease-emphasized\)/u,
    );
  });

  it('NOR-275 AC-8: 정리 타이머는 이동이 끝날 때까지 기다린다', () => {
    expect(source('../components/PageMotion.astro')).toMatch(
      /MOTION\.duration\.reveal\s*\+\s*delay/u,
    );
  });
});

describe('NOR-275 페이지 전환·모핑 CSS', () => {
  it('NOR-275 AC-4: 나가는 면은 exit 길이, 들어오는 면은 불투명도 base·이동 slow 이고 normal 로 겹친다', () => {
    const out = ruleBodyOf('::view-transition-old(root)');
    const incoming = ruleBodyOf('::view-transition-new(root)');
    expect(out).toMatch(/--motion-duration-exit/u);
    expect(incoming).toMatch(/--motion-duration-base/u);
    expect(incoming).toMatch(/--motion-duration-slow/u);
    expect(out).toMatch(/mix-blend-mode:\s*normal/u);
    expect(incoming).toMatch(/mix-blend-mode:\s*normal/u);
  });

  it('NOR-275 AC-5: 모핑 group 은 slow·glide 이고 안쪽 교차 페이드는 더 짧으며 이미지는 cover 다', () => {
    const group = ruleBodyOf('::view-transition-group(morph-title)');
    expect(group).toMatch(/--motion-duration-slow/u);
    expect(group).toMatch(/--motion-ease-glide/u);
    // NOR-278: 이미지 old/new 는 겹쳐 들어오도록 바뀌었다(reveal-motion.test.ts). 크기·cover 만 여기서 본다.
    const inner = ruleBodyOf('::view-transition-old(morph-image)');
    expect(inner).toMatch(/object-fit:\s*cover/u);
    expect(ruleBodyOf('::view-transition-new(morph-image)')).toMatch(/--motion-duration-base/u);
  });

  it('NOR-275 AC-6: 테마 전환은 이동 없이 교차 페이드만 하고 끝나면 표지를 걷는다', () => {
    const incoming = ruleBodyOf("html[data-vt='theme']::view-transition-new(root)");
    expect(incoming).toMatch(/animation/u);
    expect(incoming).not.toMatch(/rise/u);
    const toggle = source('../components/ThemeToggle.astro');
    expect(toggle).toMatch(/dataset\['vt'\]\s*=\s*'theme'/u);
    expect(toggle).toMatch(/\.finished/u);
    expect(toggle).toMatch(/delete\s+[\w.]+\.dataset\['vt'\]/u);
  });
});

describe('NOR-275 호버·누름', () => {
  it('NOR-275 AC-7: 켜질 때는 fast, 꺼질 때는 base 이고 누름은 아주 조금만 눌린다', () => {
    expect(ruleBodyOf('.portfolio-card')).toMatch(/--motion-duration-base/u);
    const on = ruleBodyOf('.portfolio-card:hover');
    expect(on).toMatch(/transition-duration:\s*var\(--motion-duration-fast\)/u);
    const press = /:active:not\(:disabled\)\s*\{[^}]*scale\(([\d.]+)\)/u.exec(css);
    const scale = Number(press?.[1]);
    expect(scale).toBeGreaterThanOrEqual(0.98);
    expect(scale).toBeLessThan(1);
  });
});

describe('NOR-275 하드코딩 제거', () => {
  it('NOR-275 AC-9: 글 관계 그래프 밖의 전환·애니메이션은 모두 토큰을 쓴다', () => {
    // 토큰 정의와 var(--motion-*) 참조를 걷어 낸 뒤에도 0 이 아닌 시간 리터럴이 남으면 하드코딩이다.
    const found = rules
      .filter((rule) => !rule.selectors.some((selector) => selector.includes('post-graph')))
      .filter((rule) =>
        /(?<![\w.-])(?!0+(?:\.0+)?m?s\b)\d*\.?\d+m?s\b/u.test(
          rule.body
            .replace(/\/\*[\s\S]*?\*\//gu, '')
            .replace(/--motion-[\w-]+\s*:[^;]+;/gu, '')
            .replace(/var\(--motion-[\w-]+\)/gu, ''),
        ),
      )
      .map((rule) => rule.selectors.join(', '));
    expect(found).toEqual([]);
  });

  it('NOR-275 AC-9: PortfolioHero 에는 시간·곡선 리터럴이 없다', () => {
    const hero = source('../components/PortfolioHero.astro');
    expect(hero).not.toMatch(/duration:\s*\d/u);
    expect(hero).not.toMatch(/cubic-bezier/u);
    expect(hero).toMatch(/swallowUntil\s*=\s*event\.timeStamp\s*\+\s*MOTION\.duration\.slow/u);
    expect(MOTION.duration.slow).toBe(480);
  });
});

describe('NOR-275 동작 줄이기', () => {
  it('NOR-275 AC-10: 모든 지속 시간 토큰이 1ms, 이동 거리가 0px 이고 페이지 전환이 꺼진다', () => {
    const reduce = rules.find(
      (rule) =>
        rule.selectors.includes(':root') && rule.body.includes('--motion-duration-fast: 1ms'),
    )?.body;
    for (const name of ['fast', 'base', 'slow', 'exit']) {
      expect(reduce, name).toMatch(new RegExp(`--motion-duration-${name}:\\s*1ms`, 'u'));
    }
    expect(reduce).toMatch(/--motion-distance-sm:\s*0px/u);
    expect(reduce).toMatch(/--motion-distance-md:\s*0px/u);
    expect(css).toMatch(/@view-transition\s*\{\s*navigation:\s*none;?\s*\}/u);
  });
});
