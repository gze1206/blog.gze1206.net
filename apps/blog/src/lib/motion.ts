/**
 * 사이트 공통 모션 토큰과 모핑·등장 도우미(NOR-267). DOM 을 만지지 않는 순수 값·함수다.
 *
 * 토큰은 `global.css` 의 `--motion-*` 와 같은 값이어야 하며 테스트가 맞춘다. 이후 모든 모션은 이 값으로
 * 만든다. 값은 NOR-275 에서 부드럽게 다시 맞췄다(들어올 때 길게 감속하고 나갈 때는 짧게).
 */
export const MOTION = {
  duration: { fast: 180, base: 320, slow: 480, exit: 200, reveal: 600 },
  ease: {
    standard: 'cubic-bezier(0.33, 1, 0.68, 1)',
    emphasized: 'cubic-bezier(0.16, 1, 0.3, 1)',
    glide: 'cubic-bezier(0.3, 0, 0, 1)',
    exit: 'cubic-bezier(0.4, 0, 0.6, 1)',
    spring:
      'linear(0, 0.091, 0.282, 0.492, 0.676, 0.818, 0.916, 0.977, 1.011, 1.025, 1.028, 1.025, 1.02, 1.014, 1.009, 1.005, 1.002, 1, 1, 0.999, 0.999, 0.999, 1)',
  },
  distance: { sm: 8, md: 16 },
  /** 관찰자 방식 등장(스크롤 연동을 모르는 브라우저). 시작 불투명도는 0 이 아니라 빈 자리가 덜 보이게 한다. */
  reveal: { fromOpacity: 0.15, rootMarginBottomPercent: 15, settleAbovePercent: 85 },
} as const;

/**
 * 스크롤 등장 대상. `global.css` 의 연동 방식 선택자 목록과 같아야 하며 테스트가 맞춘다.
 * 본문(`.prose`)과 캐러셀 안은 넣지 않는다.
 */
export const REVEAL_SELECTORS = [
  '.home-section',
  '.portfolio-list > li',
  '.related-list > li',
  '.career-timeline > li',
  '.detail__section',
  'article.border-b',
] as const;

/** 같은 목록 안에서 등장이 어긋나는 지연(ms). 간격이 일정하지 않아야 줄 서 있는 느낌이 나지 않는다. */
const REVEAL_DELAYS = [0, 45, 105, 150, 210] as const;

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

/** 목록에서 `index` 번째 항목의 등장 지연(ms). */
export function revealDelay(index: number): number {
  return REVEAL_DELAYS[Math.min(Math.max(Math.trunc(index), 0), REVEAL_DELAYS.length - 1)] ?? 0;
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
