/**
 * 이미지 라이트박스의 순수 로직(NOR-280). DOM 을 만지지 않는다.
 * 좌표는 이미지 상자의 중심을 원점으로 한 화면 픽셀이다.
 */
export const MAX_SCALE = 5;
/** 한 번 쓸어 이전·다음이나 닫기로 인정하는 최소 거리(px). */
export const SWIPE_DISTANCE = 56;
/** 우세한 축이 다른 축의 이 배수를 넘어야 방향을 인정한다. */
const DOMINANCE = 1.4;

export interface Point {
  readonly x: number;
  readonly y: number;
}

export interface Size {
  readonly width: number;
  readonly height: number;
}

export interface Transform extends Point {
  readonly scale: number;
}

export type ReleaseAction = 'prev' | 'next' | 'close' | 'none';

export function positionLabel(index: number, total: number): string {
  return `${index + 1} / ${total}`;
}

/** 묶음 안에서 한 칸 이동한다. 양 끝에서는 멈춘다. */
export function stepIndex(index: number, direction: 1 | -1, total: number): number {
  return Math.min(Math.max(index + direction, 0), Math.max(total - 1, 0));
}

export function clampScale(scale: number): number {
  return Math.min(Math.max(scale, 1), MAX_SCALE);
}

/**
 * 손을 뗄 때의 동작. 확대하지 않았을 때만 의미가 있다.
 * 왼쪽으로 쓸면 다음, 오른쪽으로 쓸면 이전, 아래로 쓸면 닫기다.
 */
export function classifyRelease(move: { dx: number; dy: number; scale: number }): ReleaseAction {
  if (move.scale > 1) return 'none';
  const ax = Math.abs(move.dx);
  const ay = Math.abs(move.dy);
  if (ax >= SWIPE_DISTANCE && ax > ay * DOMINANCE) return move.dx < 0 ? 'next' : 'prev';
  if (move.dy >= SWIPE_DISTANCE && ay > ax * DOMINANCE) return 'close';
  return 'none';
}

/** 확대한 이미지가 보이는 영역을 완전히 벗어나지 않도록 이동량을 제한한다. */
export function clampPan(pan: Point, scale: number, box: Size, view: Size): Point {
  const limit = (boxSize: number, viewSize: number): number =>
    Math.max((boxSize * scale - Math.min(boxSize * scale, viewSize)) / 2, 0);
  const lx = limit(box.width, view.width);
  const ly = limit(box.height, view.height);
  return {
    x: Math.min(Math.max(pan.x, -lx), lx) || 0,
    y: Math.min(Math.max(pan.y, -ly), ly) || 0,
  };
}

/** 커서 아래의 이미지 점이 움직이지 않도록 배율을 바꾼다. */
export function zoomAt(current: Transform, nextScale: number, cursor: Point): Transform {
  const scale = clampScale(nextScale);
  const ratio = scale / current.scale;
  return {
    scale,
    x: cursor.x - (cursor.x - current.x) * ratio,
    y: cursor.y - (cursor.y - current.y) * ratio,
  };
}

/** `object-fit: contain` 으로 상자 안에 들어가는 이미지의 크기. 원본 크기를 모르면 상자 전체를 쓴다. */
export function fitContain(box: Size, natural: Size): Size {
  if (natural.width <= 0 || natural.height <= 0) return box;
  const ratio = Math.min(box.width / natural.width, box.height / natural.height);
  return { width: natural.width * ratio, height: natural.height * ratio };
}
