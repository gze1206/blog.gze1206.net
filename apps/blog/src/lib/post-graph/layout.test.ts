import { describe, expect, it } from 'vitest';
import { buildPostGraph } from './build';
import { labelBoxes, LABEL_PROFILES, LABEL_ZOOMS } from './labels';
import { buildSyntheticCorpus } from './synthetic-corpus';

const corpus = buildSyntheticCorpus(120);
const model = buildPostGraph(corpus, 'ko');

function overlap(
  a: { left: number; right: number; top: number; bottom: number },
  b: typeof a,
): boolean {
  return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
}

describe('NOR-269 배치', () => {
  it('NOR-269 AC-11: 같은 데이터는 같은 좌표이고 입력 순서와 무관하다', () => {
    expect(buildPostGraph(corpus, 'ko')).toEqual(model);
    expect(buildPostGraph([...corpus].reverse(), 'ko')).toEqual(model);
  });

  it('NOR-269 AC-12: 모든 노드가 여백을 둔 뷰박스 안에 들어온다', () => {
    for (const node of model.nodes) {
      expect(node.x - node.r).toBeGreaterThanOrEqual(8);
      expect(node.x + node.r).toBeLessThanOrEqual(model.width - 8);
      expect(node.y - node.r).toBeGreaterThanOrEqual(8);
      expect(node.y + node.r).toBeLessThanOrEqual(model.height - 8);
    }
  });

  it('NOR-269 AC-13: 노드 원이 서로 겹치지 않는다(120편)', () => {
    let overlaps = 0;
    for (let i = 0; i < model.nodes.length; i += 1) {
      for (let j = i + 1; j < model.nodes.length; j += 1) {
        const a = model.nodes[i];
        const b = model.nodes[j];
        if (a === undefined || b === undefined) continue;
        if (Math.hypot(a.x - b.x, a.y - b.y) < a.r + b.r) overlaps += 1;
      }
    }
    expect(overlaps).toBe(0);
  });

  it('NOR-269 AC-14: 고립 노드는 연결 노드 영역 아래 띠에 놓인다', () => {
    const isolated = model.nodes.filter((node) => node.community === -1);
    const connected = model.nodes.filter((node) => node.community !== -1);
    expect(isolated.length).toBeGreaterThan(0);
    const lowest = Math.max(...connected.map((node) => node.y + node.r));
    for (const node of isolated) expect(node.y - node.r).toBeGreaterThan(lowest);
  });

  it('NOR-269 AC-15: 가중치가 큰 간선일수록 평균적으로 더 짧다', () => {
    const lengths = model.edges.map((edge) => {
      const a = model.nodes[edge.source];
      const b = model.nodes[edge.target];
      return {
        weight: edge.weight,
        length: Math.hypot((a?.x ?? 0) - (b?.x ?? 0), (a?.y ?? 0) - (b?.y ?? 0)),
      };
    });
    const sorted = [...lengths].sort((a, b) => a.weight - b.weight);
    const half = Math.floor(sorted.length / 2);
    const mean = (list: typeof sorted) =>
      list.reduce((sum, item) => sum + item.length, 0) / list.length;
    expect(mean(sorted.slice(half))).toBeLessThan(mean(sorted.slice(0, half)));
  });

  it('NOR-269 AC-16: 기본 라벨은 서로, 그리고 노드 원과 겹치지 않고 허브가 먼저 보이며 확대하면 늘어난다', () => {
    for (const profile of Object.keys(LABEL_PROFILES) as (keyof typeof LABEL_PROFILES)[]) {
      const boxes = labelBoxes(model, profile, 1);
      expect(boxes.length).toBeGreaterThan(0);
      for (let i = 0; i < boxes.length; i += 1) {
        for (let j = i + 1; j < boxes.length; j += 1) {
          const a = boxes[i];
          const b = boxes[j];
          if (a !== undefined && b !== undefined) expect(overlap(a, b)).toBe(false);
        }
        for (const node of model.nodes) {
          const a = boxes[i];
          if (a === undefined) continue;
          const circle = {
            left: node.x - node.r,
            right: node.x + node.r,
            top: node.y - node.r,
            bottom: node.y + node.r,
          };
          expect(overlap(a, circle)).toBe(false);
        }
      }
      // 중요한 노드가 먼저 보인다: 보이는 라벨의 평균 연결 세기가 전체 평균보다 높고, 허브는 2.5배 안에 드러난다.
      const strengthById = new Map(model.nodes.map((node) => [node.id, node.strength]));
      const meanAll =
        model.nodes.reduce((sum, node) => sum + node.strength, 0) / model.nodes.length;
      const meanShown =
        boxes.reduce((sum, box) => sum + (strengthById.get(box.id) ?? 0), 0) / boxes.length;
      expect(meanShown).toBeGreaterThan(meanAll);
      const hubs = [...model.nodes].sort((a, b) => b.strength - a.strength).slice(0, 3);
      const byZoom = new Set(labelBoxes(model, profile, 4).map((box) => box.id));
      for (const hub of hubs) expect(byZoom.has(hub.id)).toBe(true);

      let previous = 0;
      for (const zoom of LABEL_ZOOMS) {
        const shown = labelBoxes(model, profile, zoom).length;
        expect(shown).toBeGreaterThanOrEqual(previous);
        previous = shown;
      }
      expect(previous).toBeGreaterThan(boxes.length);
    }
    const narrow = labelBoxes(model, 'narrow', 1).length;
    const wide = labelBoxes(model, 'wide', 1).length;
    expect(narrow).toBeLessThanOrEqual(wide);
  });
});
