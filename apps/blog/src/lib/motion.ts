/**
 * 사이트 공통 모션 토큰과 모핑·등장 도우미(NOR-267). DOM 을 만지지 않는 순수 값·함수다.
 *
 * 토큰은 `global.css` 의 `--motion-*` 와 같은 값이어야 하며 테스트가 맞춘다. 이후 모든 모션은 이 값으로
 * 만든다. 값은 NOR-275 에서 부드럽게 다시 맞췄다(들어올 때 길게 감속하고 나갈 때는 짧게).
 */
export const MOTION = {
  duration: { fast: 180, base: 320, slow: 480, exit: 200, reveal: 800 },
  ease: {
    standard: 'cubic-bezier(0.33, 1, 0.68, 1)',
    emphasized: 'cubic-bezier(0.16, 1, 0.3, 1)',
    glide: 'cubic-bezier(0.3, 0, 0, 1)',
    exit: 'cubic-bezier(0.4, 0, 0.6, 1)',
    spring:
      'linear(0, 0.091, 0.282, 0.492, 0.676, 0.818, 0.916, 0.977, 1.011, 1.025, 1.028, 1.025, 1.02, 1.014, 1.009, 1.005, 1.002, 1, 1, 0.999, 0.999, 0.999, 1)',
  },
  distance: { sm: 8, md: 16, reveal: 32 },
  /**
   * 관찰자 방식 등장(GH-230). 요소가 화면 아래쪽에 닿으면 시간으로 도는 전환을 건다.
   * 스크립트가 없거나 관찰이 실패하면 속성이 붙지 않으므로 처음부터 보인다.
   */
  reveal: {
    scale: 0.96,
    /** 화면 아래 가장자리에서 이만큼 들어와야 연출을 시작한다(%). */
    triggerInsetPercent: 15,
    settleAbovePercent: 50,
    staggerStep: 90,
    staggerMax: 5,
    /** 이 시간이 지나면 대기 중인 요소를 모두 푼다(관찰이 끝내 오지 않는 경우의 안전망). */
    failsafeMs: 6000,
  },
} as const;

type RevealKind = 'up' | 'left' | 'right' | 'scale';

/** 등장 대상 한 묶음. `stagger` 이면 같은 부모 안의 순서대로 지연을 더한다. */
export interface RevealGroup {
  readonly selector: string;
  readonly kind: RevealKind;
  readonly stagger?: boolean;
}

/**
 * 스크롤 등장 대상과 연출 종류(GH-230). 먼저 나온 묶음이 우선한다. 캐러셀 안은 스크립트가 걸러 낸다.
 * `up` 은 제목·소개·본문, `scale` 은 이미지·표·코드 같은 덩어리, `left`·`right` 는 좌우로 놓인 요소다.
 */
export const REVEAL_GROUPS: readonly RevealGroup[] = [
  { selector: '.detail-nav__card--next', kind: 'right' },
  { selector: '.detail-nav__card', kind: 'left' },
  { selector: '.career-entry__period', kind: 'left' },
  { selector: '.portfolio-list > li', kind: 'up', stagger: true },
  { selector: '.related-list > li', kind: 'up', stagger: true },
  { selector: '.career-timeline > li', kind: 'up', stagger: true },
  { selector: 'article.border-b', kind: 'up', stagger: true },
  { selector: '.media-grid__item', kind: 'scale', stagger: true },
  { selector: '.detail__cover', kind: 'scale' },
  {
    selector:
      ':is(.post-body, .post-body > article) > :is(figure, img, pre, table, .block-callout, .mermaid-container, .block-bookmark, .block-github-card)',
    kind: 'scale',
  },
  { selector: '.home-section__heading', kind: 'up' },
  { selector: '.home-section__action', kind: 'up' },
  { selector: '.detail__title', kind: 'up' },
  { selector: '.detail__prose', kind: 'up' },
  { selector: '.task-list', kind: 'up' },
  { selector: '.meta-panel', kind: 'up' },
  {
    selector: ':is(.post-body, .post-body > article) > :is(h2, h3, h4, p, ul, ol, blockquote, hr)',
    kind: 'up',
  },
];

/** 같은 묶음 안에서 `index` 번째 항목의 등장 지연(ms). 간격은 일정하고 5번째에서 멈춘다. */
export function revealStagger(index: number): number {
  const { staggerStep, staggerMax } = MOTION.reveal;
  return Math.min(Math.max(Math.trunc(index), 0), staggerMax) * staggerStep;
}

/** 경로나 URL 에서 쿼리·해시와 끝 슬래시를 뗀 비교용 키. */
export function pathKey(input: string): string {
  let pathname: string;
  try {
    pathname = new URL(input || '/', 'https://gze1206.net').pathname;
  } catch {
    return '/';
  }
  return pathname.replace(/\/+$/u, '') || '/';
}

/**
 * 목적지 경로와 같은 `href` 를 가진 항목 하나를 찾는다. 없으면 `null`.
 * 비교 키 함수를 인자로 받는 것은 이 함수가 `toString` 으로 인라인 스크립트에 주입되기 때문이다.
 * 밖의 이름을 참조하면 번들러가 이름을 바꿀 때 주입된 쪽에서 깨진다.
 */
export function matchMorphItem<T extends { href: string }>(
  items: readonly T[],
  target: string,
  keyOf: (href: string) => string,
): T | null {
  const key = keyOf(target);
  return items.find((item) => keyOf(item.href) === key) ?? null;
}

/**
 * 관찰자 방식에서 요소가 보이기 시작할 때의 처리. 이미 지나쳤거나 화면 안쪽에 자리 잡은 요소는
 * 기다리지 않고 바로 보이고(`settle`), 아직 아래쪽에 있는 요소만 움직인다(`animate`).
 */
export function revealPlan(
  top: number,
  bottom: number,
  viewportHeight: number,
): 'settle' | 'animate' {
  if (bottom < 0) return 'settle';
  return top < (viewportHeight * MOTION.reveal.settleAbovePercent) / 100 ? 'settle' : 'animate';
}
