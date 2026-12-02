/**
 * 그래프 화면의 순수 규칙 (NOR-269): 이웃, 필터, 화살표 이동, 확대·이동 변환.
 * 섬(`PostGraph.tsx`)이 DOM 을 다루고, 계산은 여기서 해서 단위 테스트로 고정한다.
 */
import type { CommunityLabel } from './communities';
import type { PostGraphModel, PostGraphNode } from './build';

interface Neighbour {
  readonly index: number;
  readonly weight: number;
  readonly kinds: readonly string[];
}

/** 노드 인덱스 → 이웃 목록(가중치 큰 순). */
export function buildAdjacency(model: Pick<PostGraphModel, 'edges'>): Map<number, Neighbour[]> {
  const adjacency = new Map<number, Neighbour[]>();
  const push = (from: number, to: number, weight: number, kinds: readonly string[]): void => {
    const list = adjacency.get(from) ?? [];
    list.push({ index: to, weight, kinds });
    adjacency.set(from, list);
  };
  for (const edge of model.edges) {
    push(edge.source, edge.target, edge.weight, edge.kinds);
    push(edge.target, edge.source, edge.weight, edge.kinds);
  }
  for (const list of adjacency.values())
    list.sort((a, b) => b.weight - a.weight || a.index - b.index);
  return adjacency;
}

export interface GraphFilter {
  readonly community: number | null;
  readonly tag: string | null;
  readonly series: string | null;
  /** 카테고리 이름. 분류 지도에서 "글 관계로 보기" 로 넘어올 때 쓴다(NOR-274). */
  readonly category: string | null;
}

export function isFilterActive(filter: GraphFilter): boolean {
  return (
    filter.community !== null ||
    filter.tag !== null ||
    filter.series !== null ||
    filter.category !== null
  );
}

export function matchesFilter(node: PostGraphNode, filter: GraphFilter): boolean {
  if (filter.community !== null && node.community !== filter.community) return false;
  if (filter.tag !== null && !node.tags.includes(filter.tag)) return false;
  if (filter.series !== null && node.series !== filter.series) return false;
  if (filter.category !== null && node.category !== filter.category) return false;
  return true;
}

export type Direction = 'left' | 'right' | 'up' | 'down';

/**
 * 그 방향에서 가장 가까운 노드. 방향 축으로 앞서 있는 노드만 후보이며, 축에 수직으로 벗어난 만큼
 * 불리하게 셈한다(곧게 이어진 노드를 먼저 고른다). 갈 곳이 없으면 제자리다.
 */
export function nextNodeInDirection(
  nodes: readonly Pick<PostGraphNode, 'x' | 'y'>[],
  from: number,
  direction: Direction,
  enabled: ReadonlySet<number>,
): number {
  const origin = nodes[from];
  if (origin === undefined) return from;
  let best = from;
  let bestScore = Number.POSITIVE_INFINITY;
  for (const index of enabled) {
    if (index === from) continue;
    const node = nodes[index];
    if (node === undefined) continue;
    const dx = node.x - origin.x;
    const dy = node.y - origin.y;
    const along =
      direction === 'left' ? -dx : direction === 'right' ? dx : direction === 'up' ? -dy : dy;
    const across = direction === 'left' || direction === 'right' ? Math.abs(dy) : Math.abs(dx);
    if (along <= 0.5) continue;
    if (across > along * 2.2) continue;
    const score = along + across * 1.6;
    if (score < bestScore - 1e-9 || (Math.abs(score - bestScore) <= 1e-9 && index < best)) {
      best = index;
      bestScore = score;
    }
  }
  return best;
}

export interface ViewTransform {
  readonly k: number;
  readonly x: number;
  readonly y: number;
}

const MIN_ZOOM = 1;
const MAX_ZOOM = 6;

/** 그래프가 화면을 벗어나 빈 곳만 보이지 않도록 이동 범위를 묶는다. */
export function clampTransform(t: ViewTransform, width: number, height: number): ViewTransform {
  const k = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, t.k));
  return {
    k,
    x: Math.min(0, Math.max(width * (1 - k), t.x)),
    y: Math.min(0, Math.max(height * (1 - k), t.y)),
  };
}

/** (px, py)(뷰박스 좌표)를 화면의 같은 자리에 둔 채 `factor` 배 확대한다. */
export function zoomAt(
  t: ViewTransform,
  factor: number,
  px: number,
  py: number,
  width: number,
  height: number,
): ViewTransform {
  const k = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, t.k * factor));
  const gx = (px - t.x) / t.k;
  const gy = (py - t.y) / t.k;
  return clampTransform({ k, x: px - gx * k, y: py - gy * k }, width, height);
}

/** 노드 묶음이 화면에 꽉 차도록 맞추는 변환. */
export function fitTransform(
  nodes: readonly Pick<PostGraphNode, 'x' | 'y' | 'r'>[],
  width: number,
  height: number,
): ViewTransform {
  if (nodes.length === 0) return { k: 1, x: 0, y: 0 };
  const left = Math.min(...nodes.map((n) => n.x - n.r));
  const right = Math.max(...nodes.map((n) => n.x + n.r));
  const top = Math.min(...nodes.map((n) => n.y - n.r));
  const bottom = Math.max(...nodes.map((n) => n.y + n.r));
  const k = Math.min(
    MAX_ZOOM,
    Math.max(
      MIN_ZOOM,
      0.88 * Math.min(width / Math.max(right - left, 1), height / Math.max(bottom - top, 1)),
    ),
  );
  return clampTransform(
    { k, x: width / 2 - ((left + right) / 2) * k, y: height / 2 - ((top + bottom) / 2) * k },
    width,
    height,
  );
}

/** 군집 이름을 화면에 쓸 문자열로. 태그는 `#` 을 붙여 시리즈·카테고리와 구별한다. */
export function communityTitle(label: CommunityLabel): string {
  return label.kind === 'tag' ? `#${label.value}` : label.value;
}

interface Size {
  readonly width: number;
  readonly height: number;
}

interface Rect extends Size {
  readonly left: number;
  readonly top: number;
}

const TOOLTIP_GAP = 10;

function intersection(a: Rect, b: Rect): number {
  const w = Math.min(a.left + a.width, b.left + b.width) - Math.max(a.left, b.left);
  const h = Math.min(a.top + a.height, b.top + b.height) - Math.max(a.top, b.top);
  return w > 0 && h > 0 ? w * h : 0;
}

/**
 * 툴팁을 놓을 자리(화면 px, 캔버스 왼쪽 위 기준). 노드 원과 그 노드의 라벨(`avoid`)을 가리지
 * 않는 자리를 위·아래·옆·모서리 순으로 찾고, 모두 겹치면 격자에서 가장 가까운 빈 곳, 그것도
 * 없으면 겹침이 가장 작은 자리를 고른다. 어느 경우든 캔버스 경계 안에 둔다.
 */
export function placeTooltip(
  size: Size,
  anchor: { readonly x: number; readonly y: number; readonly r: number },
  avoid: readonly Rect[],
  bounds: Size,
): { left: number; top: number } {
  const { width: w, height: h } = size;
  const { x, y, r } = anchor;
  const clamp = (left: number, top: number): { left: number; top: number } => ({
    left: Math.min(Math.max(0, bounds.width - w), Math.max(0, left)),
    top: Math.min(Math.max(0, bounds.height - h), Math.max(0, top)),
  });
  const gap = r + TOOLTIP_GAP;
  const circle: Rect = { left: x - r - 2, top: y - r - 2, width: 2 * r + 4, height: 2 * r + 4 };
  const blockers = [circle, ...avoid];
  const cost = (spot: { left: number; top: number }): number =>
    blockers.reduce((sum, item) => sum + intersection({ ...spot, ...size }, item), 0);

  const preferred = [
    clamp(x - w / 2, y - gap - h),
    clamp(x - w / 2, y + gap),
    clamp(x + gap, y - h / 2),
    clamp(x - gap - w, y - h / 2),
    clamp(x + gap, y - gap - h),
    clamp(x - gap - w, y - gap - h),
    clamp(x + gap, y + gap),
    clamp(x - gap - w, y + gap),
  ];
  const free = preferred.find((spot) => cost(spot) === 0);
  if (free !== undefined) return free;

  let best = preferred[0] ?? { left: 0, top: 0 };
  let bestCost = cost(best);
  let bestDistance = Number.POSITIVE_INFINITY;
  for (let top = 0; top <= bounds.height - h; top += 12) {
    for (let left = 0; left <= bounds.width - w; left += 12) {
      const spot = { left, top };
      const spotCost = cost(spot);
      const distance = Math.hypot(left + w / 2 - x, top + h / 2 - y);
      if (spotCost < bestCost || (spotCost === bestCost && distance < bestDistance)) {
        best = spot;
        bestCost = spotCost;
        bestDistance = distance;
      }
    }
  }
  return best;
}

/** 뷰박스 좌표의 상자를 캔버스 화면 px 로 옮긴다(툴팁이 피할 영역 계산용). */
export function toScreenRect(
  box: {
    readonly left: number;
    readonly right: number;
    readonly top: number;
    readonly bottom: number;
  },
  t: ViewTransform,
  scale: number,
): { left: number; top: number; width: number; height: number } {
  return {
    left: (t.x + box.left * t.k) * scale,
    top: (t.y + box.top * t.k) * scale,
    width: (box.right - box.left) * t.k * scale,
    height: (box.bottom - box.top) * t.k * scale,
  };
}

/** 노드 중심·반지름을 캔버스 화면 px 로 옮긴다. */
export function toScreenAnchor(
  node: { readonly x: number; readonly y: number; readonly r: number },
  t: ViewTransform,
  scale: number,
): { x: number; y: number; r: number } {
  return {
    x: (t.x + node.x * t.k) * scale,
    y: (t.y + node.y * t.k) * scale,
    r: node.r * t.k * scale,
  };
}

/**
 * 지도 노드 라벨을 지금 어떻게 그릴지 정한다 (GH-213).
 * 호버·선택으로 이웃이 아니라 흐려진 노드도 이름은 읽혀야 하므로 `dim` 은 지우지 않고 흐리게만 한다.
 * 필터에서 빠진 노드와 아직 자리가 나지 않은 라벨만 숨긴다.
 */
export function labelState(input: {
  /** 라벨이 처음 보이는 확대 배율(0 이면 호버·포커스 때만). */
  readonly placementZoom: number;
  /** 지금 확대 단계. */
  readonly tier: number;
  /** 호버·포커스·선택 중인 노드. */
  readonly forced: boolean;
  readonly filteredOut: boolean;
  readonly dim: boolean;
}): 'show' | 'dim' | 'hide' {
  if (input.forced) return 'show';
  if (input.filteredOut) return 'hide';
  if (input.placementZoom === 0 || input.placementZoom > input.tier) return 'hide';
  return input.dim ? 'dim' : 'show';
}
