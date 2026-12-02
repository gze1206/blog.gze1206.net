import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MOTION, REVEAL_GROUPS, revealPlan, revealStagger } from './motion';

const css = readFileSync(new URL('../styles/global.css', import.meta.url), 'utf8');
const source = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

/** `{` 가 있는 위치에서 짝이 맞는 `}` 까지의 본문. */
const bodyFrom = (open: number): string => {
  let depth = 0;
  for (let i = open; i < css.length; i++) {
    if (css[i] === '{') depth++;
    if (css[i] === '}' && --depth === 0) return css.slice(open + 1, i);
  }
  return '';
};
/** 선택자로 끝나는 머리를 가진 규칙 본문을 모두 이어 붙인다(같은 선택자가 여러 규칙에 나올 수 있다). */
const ruleBody = (selector: string): string => {
  const bodies: string[] = [];
  for (let at = css.indexOf(selector + ' {'); at >= 0; at = css.indexOf(selector + ' {', at + 1)) {
    bodies.push(bodyFrom(css.indexOf('{', at)));
  }
  return bodies.join('\n');
};

/** 3차 베지에 이징 f(x). 프레임 계산용이라 이분법이면 충분하다. */
const bezierEase = (value: string) => {
  const [x1, y1, x2, y2] = /cubic-bezier\(\s*([\d.]+),\s*([\d.-]+),\s*([\d.]+),\s*([\d.-]+)\s*\)/u
    .exec(value)
    ?.slice(1)
    .map(Number) ?? [0, 0, 1, 1];
  const at = (a: number, b: number, t: number) =>
    3 * a * (1 - t) ** 2 * t + 3 * b * (1 - t) * t ** 2 + t ** 3;
  return (x: number) => {
    let lo = 0;
    let hi = 1;
    for (let i = 0; i < 40; i++) {
      const mid = (lo + hi) / 2;
      if (at(x1 ?? 0, x2 ?? 1, mid) < x) lo = mid;
      else hi = mid;
    }
    return at(y1 ?? 0, y2 ?? 1, (lo + hi) / 2);
  };
};

describe('GH-234 등장 토큰', () => {
  it('GH-234 AC-1: 지속 시간 600~700ms, 이동 20~24px, 스케일 0.95~0.98 이 토큰과 CSS 에서 같다', () => {
    expect(MOTION.duration.reveal).toBeGreaterThanOrEqual(600);
    expect(MOTION.duration.reveal).toBeLessThanOrEqual(700);
    expect(MOTION.distance.reveal).toBeGreaterThanOrEqual(20);
    expect(MOTION.distance.reveal).toBeLessThanOrEqual(24);
    expect(MOTION.distance.reveal).toBeGreaterThan(MOTION.distance.sm);
    expect(MOTION.reveal.scale).toBeGreaterThanOrEqual(0.95);
    expect(MOTION.reveal.scale).toBeLessThanOrEqual(0.98);
    expect(css).toMatch(
      new RegExp(`--motion-duration-reveal:\\s*${MOTION.duration.reveal}ms;`, 'u'),
    );
    expect(css).toMatch(
      new RegExp(`--motion-distance-reveal:\\s*${MOTION.distance.reveal}px;`, 'u'),
    );
    expect(css).toMatch(new RegExp(`--reveal-scale:\\s*${MOTION.reveal.scale};`, 'u'));
    const reduced = [
      ...css.matchAll(/@media \(prefers-reduced-motion: reduce\) \{([\s\S]*?)\n\}/gu),
    ]
      .map((match) => match[1])
      .join('\n');
    expect(reduced).toMatch(/--motion-duration-reveal:\s*1ms/u);
    expect(reduced).toMatch(/--motion-distance-reveal:\s*0px/u);
  });
});

describe('GH-230 등장 종류', () => {
  const kinds = ['up', 'left', 'right', 'scale'] as const;

  it('GH-230 AC-2: 종류마다 대기 규칙이 있고 opacity 와 transform 만 바꾼다', () => {
    for (const kind of kinds) {
      const body = ruleBody(`[data-reveal='pending'][data-reveal-kind='${kind}']`);
      expect(body, kind).not.toBe('');
      expect(body, kind).toMatch(/transform:/u);
      const props = [...body.matchAll(/([\w-]+)\s*:/gu)].map((match) => match[1]);
      expect(
        props.every((name) => name === 'opacity' || name === 'transform'),
        kind,
      ).toBe(true);
    }
    expect(ruleBody("[data-reveal='pending']")).toMatch(/opacity:\s*0\s*;/u);
    expect(ruleBody("[data-reveal='pending'][data-reveal-kind='left']")).toMatch(
      /translateX\(calc\(var\(--motion-distance-reveal\) \* -1\)\)/u,
    );
    expect(ruleBody("[data-reveal='pending'][data-reveal-kind='right']")).toMatch(
      /translateX\(var\(--motion-distance-reveal\)\)/u,
    );
    expect(ruleBody("[data-reveal='pending'][data-reveal-kind='scale']")).toMatch(
      /scale\(var\(--reveal-scale\)\)/u,
    );
  });

  it('GH-230 AC-2: 진행 전환은 불투명도·이동 모두 reveal 길이와 지연 변수를 쓴다', () => {
    const body = ruleBody("[data-reveal='in']");
    expect(body).toMatch(/opacity\s+var\(--motion-duration-reveal\)/u);
    expect(body).toMatch(/transform\s+var\(--motion-duration-reveal\)/u);
    expect(body).toMatch(/transition-delay:\s*var\(--reveal-delay/u);
  });

  it('GH-234 AC-2: 대상 목록은 네 종류를 모두 쓰고 섹션 제목·카드 목록·대표 미디어·이전·다음 카드를 담는다', () => {
    expect(new Set(REVEAL_GROUPS.map((group) => group.kind))).toEqual(new Set(kinds));
    const selectors = REVEAL_GROUPS.map((group) => group.selector).join('\n');
    for (const keep of [
      '.home-section__heading',
      '.detail__title',
      '.portfolio-list > li',
      '.related-list > li',
      '.career-timeline > li',
      'article.border-b',
      '.media-grid__item',
      '.detail__cover',
      '.detail-nav__card',
      '.post-body',
      'figure',
      'h2',
    ]) {
      expect(selectors, keep).toContain(keep);
    }
  });

  it('GH-234 AC-2: 문단·목록·인용·구분선·코드·표·콜아웃·소제목과 소개·할 일·경력 기간·더 보기는 대상이 아니다', () => {
    const selectors = REVEAL_GROUPS.map((group) => group.selector).join('\n');
    for (const small of [
      /\bp\b/u,
      /\bul\b/u,
      /\bol\b/u,
      /\bblockquote\b/u,
      /\bhr\b/u,
      /\bpre\b/u,
      /\btable\b/u,
      /\bh3\b/u,
      /\bh4\b/u,
      /block-callout/u,
      /mermaid-container/u,
      /block-bookmark/u,
      /block-github-card/u,
      /detail__prose/u,
      /task-list/u,
      /career-entry__period/u,
      /home-section__action/u,
    ]) {
      expect(selectors, String(small)).not.toMatch(small);
    }
  });
});

describe('GH-234 순차 지연', () => {
  it('GH-234 AC-3: 6번째까지 지연이 커지고 간격 60ms 이상이며 그 뒤는 6번째와 같고 400ms 를 넘지 않는다', () => {
    const delays = [0, 1, 2, 3, 4, 5, 6, 9, 40].map((index) => revealStagger(index));
    expect(delays[0]).toBe(0);
    for (let i = 1; i <= 5; i++) {
      expect((delays[i] ?? 0) - (delays[i - 1] ?? 0)).toBeGreaterThanOrEqual(60);
    }
    for (const delay of delays.slice(6)) expect(delay).toBe(delays[5]);
    for (const delay of delays) expect(delay).toBeLessThanOrEqual(400);
    expect(revealStagger(-3)).toBe(0);
  });
});

describe('GH-230 revealPlan', () => {
  it('GH-230 AC-7: 지나쳤거나 화면 안쪽에 이미 있는 요소는 바로 보이고 아래에 있는 요소만 움직인다', () => {
    expect(revealPlan(-500, -100, 800)).toBe('settle');
    expect(revealPlan(-50, 200, 800)).toBe('settle');
    expect(revealPlan(300, 600, 800)).toBe('settle');
    expect(revealPlan(0.9 * 800, 1100, 800)).toBe('animate');
    expect(revealPlan(900, 1200, 800)).toBe('animate');
  });
});

describe('GH-230 CSS 안전', () => {
  const reveal = [
    ...css.replace(/\/\*[\s\S]*?\*\//gu, '').matchAll(/[^{}]*\[data-reveal[^{}]*\{[^{}]*\}/gu),
  ]
    .map((match) => match[0])
    .join('\n');

  it('GH-230 AC-4: 스크롤 연동 방식을 쓰지 않고 시간 전환만 쓴다', () => {
    expect(css).not.toMatch(/animation-timeline/u);
    expect(css).not.toMatch(/@keyframes reveal-scroll/u);
    expect(ruleBody("[data-reveal='in']")).toMatch(/transition:/u);
  });

  it('GH-230 AC-6: 등장 CSS 는 visibility·pointer-events·animation 을 쓰지 않는다', () => {
    expect(reveal).not.toBe('');
    expect(reveal).not.toMatch(/visibility|pointer-events|animation|will-change/u);
  });

  it('GH-230 AC-5: 동작 줄이기와 인쇄에서는 속성이 있어도 그대로 보인다', () => {
    const reduced = [
      ...css.matchAll(/@media \(prefers-reduced-motion: reduce\) \{([\s\S]*?)\n\}/gu),
    ]
      .map((match) => match[1])
      .join('\n');
    expect(reduced).toMatch(/\[data-reveal\][^}]*\{[^}]*opacity:\s*1 !important/u);
    expect(css).toMatch(/@media print \{\s*\[data-reveal\]/u);
  });
});

describe('GH-230 가로 넘침', () => {
  it('GH-230 AC-7: 좌우 슬라이드가 대기하는 동안 이전·다음 카드 묶음의 가로만 잘라 문서가 넘치지 않게 한다', () => {
    const rule = ruleBody(".detail-nav:has([data-reveal='pending'])");
    expect(rule).toMatch(/overflow-x:\s*clip/u);
  });
});

describe('GH-230 PageMotion', () => {
  const script = source('../components/PageMotion.astro');

  it('GH-230 AC-5: 동작 줄이기와 관찰자 부재에서는 숨기기 전에 빠져나오고 안전 타이머가 있다', () => {
    expect(script).toMatch(/reduced\(\)\s*\|\|\s*!\('IntersectionObserver' in window\)/u);
    expect(script).toMatch(/setTimeout\(release,/u);
    expect(script).not.toMatch(/animation-timeline/u);
  });

  it('GH-230 AC-6: 끝난 요소는 속성과 지연을 걷고 캐러셀 안은 건너뛴다', () => {
    expect(script).toMatch(/removeAttribute\('data-reveal'\)/u);
    expect(script).toMatch(/removeAttribute\('data-reveal-kind'\)/u);
    expect(script).toMatch(/--reveal-delay/u);
    expect(script).toMatch(/data-portfolio-hero/u);
    expect(script).toMatch(/revealStagger\(/u);
  });
});

describe('NOR-278 페이지 전환 겹침', () => {
  const fade = (name: 'standard' | 'exit') => bezierEase(MOTION.ease[name]);
  const rootOld = ruleBody('::view-transition-old(root)');
  const rootNew = ruleBody('::view-transition-new(root)');

  it('NOR-278 AC-7: 나가는 면은 fast 지연 뒤 exit 길이로 빠지고 들어오는 면은 base 로 겹친다', () => {
    expect(rootOld).toMatch(
      /motion-fade-out\s+var\(--motion-duration-exit\)\s+var\(--motion-ease-exit\)\s+var\(--motion-duration-fast\)/u,
    );
    expect(rootNew).toMatch(/motion-fade-in\s+var\(--motion-duration-base\)/u);
  });

  it('NOR-278 AC-7: 두 면이 만드는 덮임이 전환 내내 0.98 이상이다', () => {
    const { fast, exit, base } = MOTION.duration;
    const newEase = fade('standard');
    const oldEase = fade('exit');
    let lowest = 1;
    for (let t = 0; t <= MOTION.duration.slow; t += 8) {
      const newer = newEase(Math.min(t / base, 1));
      const older = t < fast ? 1 : 1 - oldEase(Math.min((t - fast) / exit, 1));
      lowest = Math.min(lowest, 1 - (1 - newer) * (1 - older));
    }
    expect(lowest).toBeGreaterThanOrEqual(0.98);
  });

  it('NOR-278 AC-8: 모핑 이미지는 root 와 같은 지연·길이이고 제목은 기본 교차를 유지한다', () => {
    const oldImage = ruleBody('::view-transition-old(morph-image)');
    const newImage = ruleBody('::view-transition-new(morph-image)');
    expect(oldImage).toMatch(
      /motion-fade-out\s+var\(--motion-duration-exit\)\s+var\(--motion-ease-exit\)\s+var\(--motion-duration-fast\)/u,
    );
    expect(oldImage).toMatch(/mix-blend-mode:\s*normal/u);
    expect(newImage).toMatch(/motion-fade-in\s+var\(--motion-duration-base\)/u);
    const group = ruleBody(
      '::view-transition-group(morph-title),\n::view-transition-group(morph-image)',
    );
    expect(group).toMatch(/--motion-duration-slow/u);
    expect(group).toMatch(/--motion-ease-glide/u);
    const title = ruleBody(
      '::view-transition-old(morph-title),\n::view-transition-new(morph-title)',
    );
    expect(title).not.toMatch(/animation-delay/u);
    expect(title).not.toMatch(/mix-blend-mode:\s*normal/u);
  });
});
