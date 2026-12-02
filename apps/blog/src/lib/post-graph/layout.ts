/**
 * 결정적 힘 기반 배치 (NOR-269).
 *
 * 브라우저에서 시뮬레이션을 돌리면 방문할 때마다 모양이 달라지고(NOR-152 가 빌드 타임 고정을
 * 택한 이유), 모바일에서는 첫 그리기도 느려진다. 그래서 빌드 때 한 번 돌려 **최종 좌표만** 싣는다.
 * 난수는 노드 id 해시에서만 나와 같은 데이터는 언제나 같은 좌표가 된다.
 *
 * 힘: 간선 스프링(가중치가 클수록 짧게), 전역 반발(다른 군집끼리 더 강하게), 군집 앵커 인력,
 * 충돌 반경. 시뮬레이션은 처음부터 화면 영역 안에서 돌고, 고립 노드는 아래 띠에 정렬한다.
 */
interface LayoutInput {
  readonly width: number;
  readonly height: number;
  readonly pad: number;
  /** 노드 반지름. */
  readonly radius: readonly number[];
  /** 군집 id. 고립 노드는 `-1`. */
  readonly community: readonly number[];
  readonly edges: readonly {
    readonly source: number;
    readonly target: number;
    readonly weight: number;
  }[];
}

interface LayoutResult {
  readonly x: readonly number[];
  readonly y: readonly number[];
}

const ITERATIONS = 420;
const COLLISION_PASSES = 80;
const MAX_STEP = 14;
const REPEL_RANGE = 170;
const ISOLATE_SPACING = 30;
/** 작은 지도에서 라벨이 들어갈 여백: 좌우 글자 폭 절반, 아래 한 줄. */
const SMALL_INSET_X = 64;
const SMALL_INSET_BOTTOM = 48;

function hash(text: string): number {
  let value = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    value ^= text.charCodeAt(i);
    value = Math.imul(value, 16777619);
  }
  return value >>> 0;
}

/** 노드 번호에서 -1..1 의 결정적인 값 둘을 얻는다. */
function jitter(index: number): [number, number] {
  const a = hash(`x${index}`) / 4294967295;
  const b = hash(`y${index}`) / 4294967295;
  return [a * 2 - 1, b * 2 - 1];
}

export function layoutNodes(input: LayoutInput): LayoutResult {
  const { width, height, pad, radius, community, edges } = input;
  const count = radius.length;
  const x = new Array<number>(count).fill(width / 2);
  const y = new Array<number>(count).fill(height / 2);

  const isolates: number[] = [];
  const connected: number[] = [];
  for (let i = 0; i < count; i += 1) (community[i] === -1 ? isolates : connected).push(i);

  const perRow = Math.max(1, Math.floor((width - pad * 2) / ISOLATE_SPACING));
  const rows = Math.ceil(isolates.length / perRow);
  const bandHeight = rows === 0 ? 0 : rows * ISOLATE_SPACING + 12;
  const region = { left: pad, right: width - pad, top: pad, bottom: height - pad - bandHeight };
  const regionW = region.right - region.left;
  const regionH = region.bottom - region.top;

  // 군집 앵커: 큰 군집부터 타원 위에 고르게 둔다.
  const communityIds = [...new Set(connected.map((i) => community[i] ?? 0))].sort((a, b) => a - b);
  const anchors = new Map<number, { x: number; y: number }>();
  communityIds.forEach((id, index) => {
    if (communityIds.length === 1) {
      anchors.set(id, { x: region.left + regionW / 2, y: region.top + regionH / 2 });
      return;
    }
    // 둘이면 좌우로 놓는다. 뷰박스가 가로로 넓어(1000×640) 위아래로 쌓으면 폭이 남는다.
    const start = communityIds.length === 2 ? Math.PI : -Math.PI / 2;
    const angle = start + (2 * Math.PI * index) / communityIds.length;
    anchors.set(id, {
      x: region.left + regionW / 2 + Math.cos(angle) * regionW * 0.3,
      y: region.top + regionH / 2 + Math.sin(angle) * regionH * 0.32,
    });
  });

  const members = new Map<number, number[]>();
  for (const node of connected) {
    const id = community[node] ?? 0;
    const list = members.get(id) ?? [];
    list.push(node);
    members.set(id, list);
  }
  for (const [id, list] of members) {
    const anchor = anchors.get(id) ?? { x: width / 2, y: height / 2 };
    list.forEach((node, order) => {
      const angle = order * 2.399963;
      const spread = 9 * Math.sqrt(order + 1);
      const [jx, jy] = jitter(node);
      x[node] = anchor.x + Math.cos(angle) * spread + jx * 2;
      y[node] = anchor.y + Math.sin(angle) * spread + jy * 2;
    });
  }

  const maxWeight = edges.reduce((max, edge) => Math.max(max, edge.weight), 0.0001);
  const links = edges.filter(
    (edge) => community[edge.source] !== -1 && community[edge.target] !== -1,
  );
  const vx = new Array<number>(count).fill(0);
  const vy = new Array<number>(count).fill(0);

  const clamp = (node: number): void => {
    const r = radius[node] ?? 6;
    x[node] = Math.min(region.right - r, Math.max(region.left + r, x[node] ?? 0));
    y[node] = Math.min(region.bottom - r, Math.max(region.top + r, y[node] ?? 0));
  };

  for (let step = 0; step < ITERATIONS; step += 1) {
    const alpha = Math.max(0.03, 1 - step / (ITERATIONS * 0.8));

    for (let a = 0; a < connected.length; a += 1) {
      const i = connected[a] ?? 0;
      for (let b = a + 1; b < connected.length; b += 1) {
        const j = connected[b] ?? 0;
        let dx = (x[j] ?? 0) - (x[i] ?? 0);
        let dy = (y[j] ?? 0) - (y[i] ?? 0);
        let distance = Math.hypot(dx, dy);
        if (distance < 0.01) {
          const [jx, jy] = jitter(i * 7919 + j);
          dx = jx;
          dy = jy;
          distance = Math.hypot(dx, dy) || 1;
        }
        if (distance > REPEL_RANGE) continue;
        const charge = community[i] === community[j] ? 1500 : 1700;
        // 가까울수록 강하고 범위 끝에서 0 이 되는 단거리 반발. 멀리 있는 군집까지 벽으로 밀지 않는다.
        const force = charge * (1 / distance - 1 / REPEL_RANGE) * alpha;
        vx[i] = (vx[i] ?? 0) - (dx / distance) * force;
        vy[i] = (vy[i] ?? 0) - (dy / distance) * force;
        vx[j] = (vx[j] ?? 0) + (dx / distance) * force;
        vy[j] = (vy[j] ?? 0) + (dy / distance) * force;
      }
    }

    for (const edge of links) {
      const { source: i, target: j } = edge;
      const dx = (x[j] ?? 0) - (x[i] ?? 0);
      const dy = (y[j] ?? 0) - (y[i] ?? 0);
      const distance = Math.hypot(dx, dy) || 1;
      const strength = Math.min(1, edge.weight / maxWeight);
      // 가중치가 클수록 짧게 당긴다.
      const rest = (radius[i] ?? 6) + (radius[j] ?? 6) + 26 + 80 * (1 - strength);
      const pull = (distance - rest) * (0.05 + 0.12 * strength) * (0.4 + alpha);
      vx[i] = (vx[i] ?? 0) + (dx / distance) * pull;
      vy[i] = (vy[i] ?? 0) + (dy / distance) * pull;
      vx[j] = (vx[j] ?? 0) - (dx / distance) * pull;
      vy[j] = (vy[j] ?? 0) - (dy / distance) * pull;
    }

    for (const node of connected) {
      const anchor = anchors.get(community[node] ?? 0);
      if (anchor !== undefined) {
        vx[node] = (vx[node] ?? 0) + (anchor.x - (x[node] ?? 0)) * 0.02 * alpha;
        vy[node] = (vy[node] ?? 0) + (anchor.y - (y[node] ?? 0)) * 0.02 * alpha;
      }
      const cx = region.left + regionW / 2;
      const cy = region.top + regionH / 2;
      vx[node] = (vx[node] ?? 0) + (cx - (x[node] ?? 0)) * 0.002;
      vy[node] = (vy[node] ?? 0) + (cy - (y[node] ?? 0)) * 0.002;

      const speed = Math.hypot(vx[node] ?? 0, vy[node] ?? 0);
      const scale = speed > MAX_STEP ? MAX_STEP / speed : 1;
      x[node] = (x[node] ?? 0) + (vx[node] ?? 0) * scale;
      y[node] = (y[node] ?? 0) + (vy[node] ?? 0) * scale;
      vx[node] = (vx[node] ?? 0) * 0.55;
      vy[node] = (vy[node] ?? 0) * 0.55;
      clamp(node);
    }
  }

  const hub = ringHub(connected, communityIds.length, radius);
  if (hub !== null) {
    // 분류 하나에 태그 몇 개뿐인 지도: 힘 배치는 한쪽으로 쏠린 군집을 만들기 쉽다. 큰 노드를 가운데 두고
    // 나머지를 타원에 고르게 놓는다. 순서는 힘 배치가 만든 각도 순서를 따라 가까운 노드끼리 이웃에 둔다.
    // 라벨이 노드 아래에 붙으므로 좌우와 아래에 라벨 몫의 여백을 남긴다.
    const around = connected.filter((n) => n !== hub);
    const hx = x[hub] ?? 0;
    const hy = y[hub] ?? 0;
    around.sort(
      (a, b) =>
        Math.atan2((y[a] ?? 0) - hy, (x[a] ?? 0) - hx) -
          Math.atan2((y[b] ?? 0) - hy, (x[b] ?? 0) - hx) || a - b,
    );
    const maxR = Math.max(...around.map((n) => radius[n] ?? 0));
    const rx = regionW / 2 - SMALL_INSET_X;
    const ry = (regionH - SMALL_INSET_BOTTOM) / 2 - maxR;
    const cx = region.left + regionW / 2;
    const cy = region.top + (regionH - SMALL_INSET_BOTTOM) / 2;
    x[hub] = cx;
    y[hub] = cy;
    around.forEach((node, order) => {
      const angle = -Math.PI / 2 + (2 * Math.PI * (order + 0.5)) / around.length;
      x[node] = cx + Math.cos(angle) * rx;
      y[node] = cy + Math.sin(angle) * ry;
      clamp(node);
    });
  } else if (connected.length > 1) {
    // 글이 많은 지도는 영역을 이미 채우므로 균일하게 조금만 키운다.
    const left = Math.min(...connected.map((n) => (x[n] ?? 0) - (radius[n] ?? 0)));
    const right = Math.max(...connected.map((n) => (x[n] ?? 0) + (radius[n] ?? 0)));
    const top = Math.min(...connected.map((n) => (y[n] ?? 0) - (radius[n] ?? 0)));
    const bottom = Math.max(...connected.map((n) => (y[n] ?? 0) + (radius[n] ?? 0)));
    const grow = Math.min(
      connected.length <= 12 ? 3 : 1.6,
      regionW / Math.max(right - left, 1),
      regionH / Math.max(bottom - top, 1),
    );
    if (grow > 1) {
      const midX = (left + right) / 2;
      const midY = (top + bottom) / 2;
      for (const node of connected) {
        x[node] = region.left + regionW / 2 + ((x[node] ?? 0) - midX) * grow;
        y[node] = region.top + regionH / 2 + ((y[node] ?? 0) - midY) * grow;
        clamp(node);
      }
    }
  }

  // 겹침 풀기: 원과 원이 닿지 않을 때까지 서로 민다.
  for (let pass = 0; pass < COLLISION_PASSES; pass += 1) {
    let moved = false;
    for (let a = 0; a < connected.length; a += 1) {
      const i = connected[a] ?? 0;
      for (let b = a + 1; b < connected.length; b += 1) {
        const j = connected[b] ?? 0;
        const minDistance = (radius[i] ?? 6) + (radius[j] ?? 6) + 5;
        let dx = (x[j] ?? 0) - (x[i] ?? 0);
        let dy = (y[j] ?? 0) - (y[i] ?? 0);
        let distance = Math.hypot(dx, dy);
        if (distance >= minDistance) continue;
        if (distance < 0.01) {
          const [jx, jy] = jitter(i * 104729 + j);
          dx = jx || 1;
          dy = jy;
          distance = Math.hypot(dx, dy);
        }
        const push = (minDistance - distance) / 2 + 0.01;
        x[i] = (x[i] ?? 0) - (dx / distance) * push;
        y[i] = (y[i] ?? 0) - (dy / distance) * push;
        x[j] = (x[j] ?? 0) + (dx / distance) * push;
        y[j] = (y[j] ?? 0) + (dy / distance) * push;
        moved = true;
      }
    }
    for (const node of connected) clamp(node);
    if (!moved) break;
  }

  // 고립 노드: 아래 띠에 가지런히 놓는다.
  isolates.forEach((node, order) => {
    const row = Math.floor(order / perRow);
    const inRow = Math.min(perRow, isolates.length - row * perRow);
    const column = order % perRow;
    x[node] = width / 2 + (column - (inRow - 1) / 2) * ISOLATE_SPACING;
    y[node] = height - pad - bandHeight + 12 + row * ISOLATE_SPACING + ISOLATE_SPACING / 2 - 6;
  });

  return { x: x.map(round2), y: y.map(round2) };
}

/** 분류 하나에 노드 12개 이하인 작은 지도의 허브(가장 큰 노드). 해당하지 않으면 `null`. */
function ringHub(
  connected: readonly number[],
  communities: number,
  radius: readonly number[],
): number | null {
  if (communities !== 1 || connected.length < 3 || connected.length > 12) return null;
  let best = connected[0] ?? 0;
  for (const node of connected) if ((radius[node] ?? 0) > (radius[best] ?? 0)) best = node;
  return best;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}
