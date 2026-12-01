import { describe, expect, it } from 'vitest';
import { buildPostGraph } from './build';
import {
  buildAdjacency,
  fitTransform,
  matchesFilter,
  nextNodeInDirection,
  placeTooltip,
  zoomAt,
  type GraphFilter,
} from './graph-view';
import { buildSyntheticCorpus } from './synthetic-corpus';

const model = buildPostGraph(buildSyntheticCorpus(60), 'ko');
const none: GraphFilter = { community: null, tag: null, series: null, category: null };

describe('NOR-269 그래프 보기 규칙', () => {
  it('NOR-269 AC-18: 이웃 목록은 가중치가 큰 순이고 양방향으로 대칭이다', () => {
    const adjacency = buildAdjacency(model);
    for (const edge of model.edges) {
      expect(adjacency.get(edge.source)?.some((n) => n.index === edge.target)).toBe(true);
      expect(adjacency.get(edge.target)?.some((n) => n.index === edge.source)).toBe(true);
    }
    for (const list of adjacency.values()) {
      for (let i = 1; i < list.length; i += 1) {
        expect(list[i - 1]?.weight ?? 0).toBeGreaterThanOrEqual(list[i]?.weight ?? 0);
      }
    }
  });

  it('NOR-269 AC-19: 필터는 군집·태그·시리즈 조건을 모두 만족하는 노드만 남긴다', () => {
    expect(model.nodes.every((node) => matchesFilter(node, none))).toBe(true);

    const first = model.nodes.find((node) => node.community === 0);
    expect(first).toBeDefined();
    const byCommunity = model.nodes.filter((node) =>
      matchesFilter(node, { ...none, community: 0 }),
    );
    expect(byCommunity.length).toBeGreaterThan(0);
    expect(byCommunity.every((node) => node.community === 0)).toBe(true);

    const tag = first?.tags[0] ?? '';
    const both = model.nodes.filter((node) => matchesFilter(node, { ...none, community: 0, tag }));
    expect(both.every((node) => node.community === 0 && node.tags.includes(tag))).toBe(true);
    expect(both.length).toBeLessThanOrEqual(byCommunity.length);
  });

  it('NOR-269 AC-20: 화살표 이동은 그 방향에서 가장 가까운 노드로 가고, 막다른 곳에서는 제자리다', () => {
    const origin = model.nodes.findIndex((node) => node.community !== -1);
    const enabled = new Set(model.nodes.map((_, index) => index));
    const from = model.nodes[origin];
    for (const direction of ['left', 'right', 'up', 'down'] as const) {
      const target = nextNodeInDirection(model.nodes, origin, direction, enabled);
      if (target === origin) continue;
      const to = model.nodes[target];
      if (from === undefined || to === undefined) continue;
      if (direction === 'left') expect(to.x).toBeLessThan(from.x);
      if (direction === 'right') expect(to.x).toBeGreaterThan(from.x);
      if (direction === 'up') expect(to.y).toBeLessThan(from.y);
      if (direction === 'down') expect(to.y).toBeGreaterThan(from.y);
    }
    // 켜진 노드가 자기뿐이면 갈 곳이 없다.
    expect(nextNodeInDirection(model.nodes, origin, 'right', new Set([origin]))).toBe(origin);
  });

  it('NOR-269 AC-21: 확대는 기준점을 고정하고 배율은 1~6 안에 머문다', () => {
    const start = { k: 1, x: 0, y: 0 };
    const zoomed = zoomAt(start, 2, 500, 320, model.width, model.height);
    expect(zoomed.k).toBe(2);
    // 기준점(500,320)이 화면에서 같은 자리에 있어야 한다.
    expect(zoomed.x + 500 * zoomed.k - 500 * 1).toBeCloseTo(0, 5);
    expect(zoomAt(start, 100, 0, 0, model.width, model.height).k).toBe(6);
    expect(zoomAt(start, 0.01, 0, 0, model.width, model.height).k).toBe(1);

    const fit = fitTransform(
      model.nodes.filter((node) => node.community === 0),
      model.width,
      model.height,
    );
    expect(fit.k).toBeGreaterThanOrEqual(1);
    expect(fit.k).toBeLessThanOrEqual(6);
  });
});

describe('NOR-274 툴팁 위치', () => {
  const bounds = { width: 800, height: 500 };
  const hit = (
    a: { left: number; top: number; width: number; height: number },
    b: { left: number; top: number; width: number; height: number },
  ): boolean =>
    a.left < b.left + b.width &&
    b.left < a.left + a.width &&
    a.top < b.top + b.height &&
    b.top < a.top + a.height;

  it('NOR-274 AC-8: 노드 원과 라벨을 가리지 않고 경계 안에 들어간다', () => {
    const size = { width: 220, height: 80 };
    const cases = [
      { x: 400, y: 250 },
      { x: 20, y: 20 },
      { x: 790, y: 30 },
      { x: 30, y: 480 },
      { x: 780, y: 470 },
    ];
    for (const anchor of cases) {
      const label = { left: anchor.x - 40, top: anchor.y + 12, width: 80, height: 14 };
      const spot = placeTooltip(size, { ...anchor, r: 10 }, [label], bounds);
      const box = { ...spot, ...size };
      expect(box.left).toBeGreaterThanOrEqual(0);
      expect(box.top).toBeGreaterThanOrEqual(0);
      expect(box.left + box.width).toBeLessThanOrEqual(bounds.width);
      expect(box.top + box.height).toBeLessThanOrEqual(bounds.height);
      expect(hit(box, label)).toBe(false);
      expect(hit(box, { left: anchor.x - 10, top: anchor.y - 10, width: 20, height: 20 })).toBe(
        false,
      );
    }
  });
});
