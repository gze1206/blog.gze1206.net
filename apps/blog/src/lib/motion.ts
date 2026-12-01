/**
 * 사이트 공통 모션 토큰과 모핑·등장 도우미(NOR-267). DOM 을 만지지 않는 순수 값·함수다.
 *
 * 토큰은 `global.css` 의 `--motion-*` 와 같은 값이어야 하며 테스트가 맞춘다. 캐러셀(NOR-263)에서
 * 정한 시간·이징·거리를 그대로 올린 것이라, 이후 모든 모션은 이 값으로 만든다.
 */
export const MOTION = {
  duration: { fast: 120, base: 240, slow: 400 },
  ease: {
    standard: 'cubic-bezier(0.4, 0, 0.2, 1)',
    emphasized: 'cubic-bezier(0.22, 0.8, 0.3, 1)',
    exit: 'cubic-bezier(0.4, 0, 1, 1)',
  },
  distance: { sm: 8, md: 16 },
} as const;

/** 같은 목록 안에서 등장이 어긋나는 간격과 그 상한(ms). */
const REVEAL_STEP_MS = 40;
const REVEAL_MAX_MS = 160;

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
  return Math.min(Math.max(index, 0) * REVEAL_STEP_MS, REVEAL_MAX_MS);
}
