/**
 * 캐러셀 전환 연출의 순수 계산(NOR-263). DOM 을 만지지 않으므로 단위 검증이 된다.
 * 오프셋은 모두 가로 px 이고, 오른쪽이 양수다.
 */

import { MOTION } from './motion';

export type Direction = 'next' | 'prev';
type SwipeIntent = Direction | 'stay';

/** 슬라이드 이동 시간(ms)과 이징. 300~500ms 범위를 지킨다. */
const SLIDE_MS = MOTION.duration.slow;
const SLIDE_EASING = MOTION.ease.emphasized;
/** 본문(제목·요약·기간)이 슬라이드보다 늦게 따라오는 시간과 이동량. */
const BODY_DELAY_MS = MOTION.duration.fast;
const BODY_SHIFT_PX = MOTION.distance.md;
/** 동작 줄이기에서 쓰는 교차 페이드 시간. */
const REDUCED_MS = 160;
/** 스와이프로 인정하는 이동 비율과 속도(px/ms). */
const SWIPE_RATIO = 0.25;
const SWIPE_VELOCITY = 0.5;

export function stepIndex(index: number, delta: 1 | -1, length: number) {
  const direction: Direction = delta > 0 ? 'next' : 'prev';
  if (length < 2) return { index: 0, direction };
  return { index: (index + delta + length) % length, direction };
}

export function swipeIntent(input: {
  dx: number;
  dy: number;
  width: number;
  elapsedMs: number;
}): SwipeIntent {
  const { dx, dy, width, elapsedMs } = input;
  if (Math.abs(dy) > Math.abs(dx)) return 'stay';
  const far = Math.abs(dx) >= width * SWIPE_RATIO;
  const fast = Math.abs(dx) / Math.max(elapsedMs, 1) >= SWIPE_VELOCITY && Math.abs(dx) >= 20;
  if (!far && !fast) return 'stay';
  return dx < 0 ? 'next' : 'prev';
}

const px = (value: number) => `translateX(${value}px)`;

/**
 * 한 번의 전환에서 나가는 슬라이드, 들어오는 슬라이드, 들어오는 본문의 키프레임과 시간.
 * `offset` 은 손가락으로 끌던 현재 위치라서, 놓은 자리에서 이어서 움직인다.
 */
export function slideFrames(input: {
  direction: Direction;
  offset: number;
  width: number;
  reduced: boolean;
}) {
  const { direction, offset, width, reduced } = input;
  if (reduced) {
    return {
      leaving: [{ opacity: 1 }, { opacity: 0 }] as Keyframe[],
      entering: [{ opacity: 0 }, { opacity: 1 }] as Keyframe[],
      body: [{ opacity: 1 }, { opacity: 1 }] as Keyframe[],
      timing: {
        slide: { duration: REDUCED_MS, easing: 'linear' },
        body: { duration: REDUCED_MS, delay: 0, easing: 'linear' },
      },
    };
  }
  const sign = direction === 'next' ? 1 : -1;
  return {
    leaving: [{ transform: px(offset) }, { transform: px(-sign * width) }] as Keyframe[],
    entering: [{ transform: px(sign * width + offset) }, { transform: px(0) }] as Keyframe[],
    body: [
      { opacity: 0, transform: px(sign * BODY_SHIFT_PX) },
      { opacity: 1, transform: px(0) },
    ] as Keyframe[],
    timing: {
      slide: { duration: SLIDE_MS, easing: SLIDE_EASING },
      body: { duration: SLIDE_MS - BODY_DELAY_MS, delay: BODY_DELAY_MS, easing: SLIDE_EASING },
    },
  };
}

/** 전환이 이 시간 안에 정리되지 않으면 감시 타이머가 강제로 정지 상태로 되돌린다. */
export function settleDelay(reduced: boolean) {
  const { timing } = slideFrames({ direction: 'next', offset: 0, width: 0, reduced });
  return Math.max(timing.slide.duration, timing.body.delay + timing.body.duration) + 250;
}
