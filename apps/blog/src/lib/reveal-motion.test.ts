import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MOTION, REVEAL_SELECTORS, revealPlan } from './motion';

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
/** 머리말 정규식에 맞는 첫 블록의 본문. */
const blockOf = (head: RegExp): string => {
  const match = head.exec(css);
  return match ? bodyFrom(css.indexOf('{', match.index)) : '';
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

describe('NOR-278 등장 토큰', () => {
  it('NOR-278 AC-1: reveal 지속 시간은 500~700ms 이고 토큰과 같으며 동작 줄이기에서 1ms 다', () => {
    expect(MOTION.duration.reveal).toBeGreaterThanOrEqual(500);
    expect(MOTION.duration.reveal).toBeLessThanOrEqual(700);
    expect(css).toMatch(
      new RegExp(`--motion-duration-reveal:\\s*${MOTION.duration.reveal}ms;`, 'u'),
    );
    expect(css).toMatch(
      /@media \(prefers-reduced-motion: reduce\) \{[\s\S]*?--motion-duration-reveal:\s*1ms/u,
    );
  });

  it('NOR-278 AC-2: 시작 불투명도는 0 이 아닌 낮은 값이고 아래쪽 여유는 양수다', () => {
    expect(MOTION.reveal.fromOpacity).toBeGreaterThan(0);
    expect(MOTION.reveal.fromOpacity).toBeLessThanOrEqual(0.3);
    expect(MOTION.reveal.rootMarginBottomPercent).toBeGreaterThan(0);
    expect(css).toMatch(new RegExp(`--reveal-from-opacity:\\s*${MOTION.reveal.fromOpacity};`, 'u'));
    const pending = ruleBody("[data-reveal='pending']");
    expect(pending).toMatch(/opacity:\s*var\(--reveal-from-opacity\)/u);
    expect(pending).not.toMatch(/opacity:\s*0\s*;/u);
  });

  it('NOR-278 AC-2: 관찰자 전환은 불투명도·이동 모두 reveal 길이다', () => {
    const body = ruleBody("[data-reveal='in']");
    expect(body).toMatch(/opacity\s+var\(--motion-duration-reveal\)/u);
    expect(body).toMatch(/transform\s+var\(--motion-duration-reveal\)/u);
  });
});

describe('NOR-278 revealPlan', () => {
  it('NOR-278 AC-3: 지나쳤거나 화면 안쪽에 이미 있는 요소는 바로 보이고 아래에 있는 요소만 움직인다', () => {
    expect(revealPlan(-500, -100, 800)).toBe('settle');
    expect(revealPlan(-50, 200, 800)).toBe('settle');
    expect(revealPlan(300, 600, 800)).toBe('settle');
    expect(revealPlan(0.84 * 800, 1000, 800)).toBe('settle');
    expect(revealPlan(0.9 * 800, 1100, 800)).toBe('animate');
    expect(revealPlan(900, 1200, 800)).toBe('animate');
  });
});

describe('NOR-278 스크롤 연동 CSS', () => {
  const supports = blockOf(/@supports \(animation-timeline: view\(\)\)/u);
  const linked = supports;

  it('NOR-278 AC-4: view() 타임라인과 entry 구간과 backwards 채움을 쓰고 선택자를 모두 담는다', () => {
    expect(supports).not.toBe('');
    expect(linked).toMatch(/animation-timeline:\s*view\(\)/u);
    expect(linked).toMatch(/animation-range:\s*entry 0%\s+entry\s+min\(100%,\s*\d+px\)/u);
    expect(linked).toMatch(/\bbackwards\b/u);
    for (const selector of REVEAL_SELECTORS) expect(linked, selector).toContain(selector);
  });

  it('NOR-278 AC-4: 캐러셀 안은 제외하고 동작 줄이기가 아닐 때만 켜진다', () => {
    expect(linked).toMatch(/:not\(\[data-portfolio-hero\]\s*\*\)/u);
    expect(supports).toMatch(/@media screen and \(prefers-reduced-motion: no-preference\)/u);
  });

  it('NOR-278 AC-5: 키프레임은 opacity 와 transform 만 바꾸고 이동은 토큰을 쓴다', () => {
    const frames = blockOf(/@keyframes reveal-scroll/u);
    expect(frames).toMatch(/opacity:\s*var\(--reveal-from-opacity\)/u);
    expect(frames).toMatch(/translateY\(var\(--motion-distance-sm\)\)/u);
    const props = [...frames.matchAll(/([\w-]+)\s*:/gu)].map((match) => match[1]);
    expect(props.every((name) => name === 'opacity' || name === 'transform')).toBe(true);
  });

  it('NOR-278 AC-6: 관찰자 모드이면 연동 CSS 가 꺼진다', () => {
    expect(linked).toMatch(/html:not\(\[data-reveal-mode='observer'\]\)/u);
  });
});

describe('NOR-278 PageMotion', () => {
  const script = source('../components/PageMotion.astro');

  it('NOR-278 AC-6: 지원되면 관찰자를 만들지 않고 미지원·강제이면 모드 속성을 붙인다', () => {
    expect(script).toMatch(/CSS\.supports\(\s*'animation-timeline'\s*,\s*'view\(\)'\s*\)/u);
    expect(script).toMatch(/revealMode/u);
    expect(script).toMatch(/'observer'/u);
  });

  it('NOR-278 AC-2: 트리거 여유와 정리 타이머가 reveal 토큰을 쓴다', () => {
    expect(script).toMatch(/rootMarginBottomPercent/u);
    expect(script).toMatch(/MOTION\.duration\.reveal\s*\+\s*delay/u);
    expect(script).toMatch(/revealPlan\(/u);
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
