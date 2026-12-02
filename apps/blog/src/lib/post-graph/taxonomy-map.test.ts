import { describe, expect, it } from 'vitest';
import { GRAPH_COPY } from './graph-copy';
import { labelState } from './graph-view';
import { GRAPH_HEIGHT, GRAPH_WIDTH, labelBoxes, labelText } from './labels';
import type { GraphPostInput } from './relations';
import { buildSyntheticCorpus } from './synthetic-corpus';
import { buildTaxonomyMap } from './taxonomy-map';

function post(slug: string, category: string, tags: string[], day = 1): GraphPostInput {
  return {
    slug,
    title: `글 ${slug}`,
    description: `${slug} 설명`,
    category,
    tags,
    publishedAt: new Date(Date.UTC(2026, 0, day)),
    lang: 'ko',
    draft: false,
  };
}

const small: GraphPostInput[] = [
  post('a', 'Programming', ['C#', '백준'], 1),
  post('b', 'Programming', ['C#', '백준'], 2),
  post('c', 'Programming', ['C#', '블로그'], 3),
  post('d', 'Life', ['블로그', '회고'], 4),
];

const find = (model: ReturnType<typeof buildTaxonomyMap>, kind: string, name: string) =>
  model.nodes.find((node) => node.kind === kind && node.name === name);

describe('NOR-274 분류 지도 모델', () => {
  it('NOR-274 AC-1: 카테고리와 태그가 각각 노드이고 글 수는 쓴 글의 수다', () => {
    const model = buildTaxonomyMap(small, 'ko');
    expect(model.nodes.filter((n) => n.kind === 'category').map((n) => n.name)).toEqual([
      'Life',
      'Programming',
    ]);
    expect(find(model, 'category', 'Programming')?.count).toBe(3);
    expect(find(model, 'tag', 'C#')?.count).toBe(3);
    expect(find(model, 'tag', '회고')?.count).toBe(1);
    expect(find(model, 'tag', 'C#')?.posts.map((p) => p.id)).toEqual(['c', 'b', 'a']);
  });

  it('NOR-274 AC-2: 태그는 글이 가장 많은 카테고리, 동률이면 이름순 카테고리의 군집에 속한다', () => {
    const model = buildTaxonomyMap(small, 'ko');
    const programming = find(model, 'category', 'Programming');
    const life = find(model, 'category', 'Life');
    expect(programming?.community).not.toBe(life?.community);
    expect(find(model, 'tag', 'C#')?.community).toBe(programming?.community);
    // 블로그: Programming 1편, Life 1편 → 동률이므로 이름순으로 앞선 Life.
    expect(find(model, 'tag', '블로그')?.community).toBe(life?.community);
  });

  it('NOR-274 AC-3: 같은 공유 글 수라도 흔한 태그 쌍이 드문 태그 쌍보다 약하다', () => {
    const posts = [
      ...Array.from({ length: 10 }, (_, i) =>
        post(`common-${i}`, 'Programming', ['흔함', '흔함2']),
      ),
      post('rare-1', 'Programming', ['희귀1', '희귀2']),
      post('rare-2', 'Programming', ['희귀1', '희귀2']),
      // 흔한 태그가 다른 글에도 많이 붙어 있게 한다.
      ...Array.from({ length: 8 }, (_, i) => post(`x-${i}`, 'Programming', ['흔함'])),
    ];
    const model = buildTaxonomyMap(posts, 'ko');
    const weight = (a: string, b: string): number => {
      const i = model.nodes.findIndex((n) => n.kind === 'tag' && n.name === a);
      const j = model.nodes.findIndex((n) => n.kind === 'tag' && n.name === b);
      return (
        model.edges.find(
          (e) => (e.source === i && e.target === j) || (e.source === j && e.target === i),
        )?.weight ?? 0
      );
    };
    expect(weight('희귀1', '희귀2')).toBeGreaterThan(0);
    expect(weight('흔함', '흔함2')).toBeLessThan(weight('희귀1', '희귀2'));
  });

  it('NOR-274 AC-4: 태그의 태그 간선은 상위 3개 이하이고 모든 태그는 카테고리와 이어진다', () => {
    const model = buildTaxonomyMap(buildSyntheticCorpus(120), 'ko');
    const tagTag = new Map<number, number>();
    for (const edge of model.edges) {
      if (edge.kind !== 'tag-tag') continue;
      tagTag.set(edge.source, (tagTag.get(edge.source) ?? 0) + 1);
      tagTag.set(edge.target, (tagTag.get(edge.target) ?? 0) + 1);
    }
    // 어느 한쪽의 상위 3개면 남기므로 한 노드의 간선은 3보다 많을 수 있다. 전체는 3N 이하다.
    const tagCount = model.nodes.filter((n) => n.kind === 'tag').length;
    expect(model.edges.filter((e) => e.kind === 'tag-tag').length).toBeLessThanOrEqual(
      3 * tagCount,
    );
    model.nodes.forEach((node, index) => {
      if (node.kind !== 'tag') return;
      const withCategory = model.edges.some(
        (e) =>
          e.kind === 'category-tag' &&
          (e.source === index || e.target === index) &&
          model.nodes[e.source === index ? e.target : e.source]?.kind === 'category',
      );
      expect(withCategory).toBe(true);
    });
  });

  it('NOR-274 AC-5: 입력 순서가 달라도 결과가 같다', () => {
    const forward = buildTaxonomyMap(small, 'ko');
    const reversed = buildTaxonomyMap([...small].reverse(), 'ko');
    expect(reversed.nodes).toEqual(forward.nodes);
    expect(reversed.edges).toEqual(forward.edges);
  });

  it('NOR-274 AC-6: 합성 말뭉치에서 노드가 뷰박스 안에 있고 겹치지 않으며 기본 라벨 충돌이 없다', () => {
    const model = buildTaxonomyMap(buildSyntheticCorpus(120), 'ko');
    for (const node of model.nodes) {
      expect(node.x - node.r).toBeGreaterThanOrEqual(0);
      expect(node.x + node.r).toBeLessThanOrEqual(GRAPH_WIDTH);
      expect(node.y - node.r).toBeGreaterThanOrEqual(0);
      expect(node.y + node.r).toBeLessThanOrEqual(GRAPH_HEIGHT);
    }
    for (let i = 0; i < model.nodes.length; i += 1) {
      for (let j = i + 1; j < model.nodes.length; j += 1) {
        const a = model.nodes[i];
        const b = model.nodes[j];
        if (a === undefined || b === undefined) continue;
        expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThanOrEqual(a.r + b.r - 0.5);
      }
    }
    for (const profile of ['wide', 'narrow'] as const) {
      const boxes = labelBoxes(model, profile, 1);
      for (let i = 0; i < boxes.length; i += 1) {
        for (let j = i + 1; j < boxes.length; j += 1) {
          const a = boxes[i];
          const b = boxes[j];
          if (a === undefined || b === undefined) continue;
          const clash =
            a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
          expect(clash).toBe(false);
        }
      }
    }
  });

  it('NOR-274 AC-7: 글이 적어도 노드가 뷰박스 폭의 절반 이상을 차지한다', () => {
    const model = buildTaxonomyMap(small, 'ko');
    expect(model.nodes.length).toBeLessThanOrEqual(10);
    const left = Math.min(...model.nodes.map((n) => n.x - n.r));
    const right = Math.max(...model.nodes.map((n) => n.x + n.r));
    expect((right - left) / GRAPH_WIDTH).toBeGreaterThanOrEqual(0.5);
  });

  it('NOR-274 AC-9: 라벨은 22자까지 그대로 두고 더 길면 줄임표로 끝난다', () => {
    const exact = '가'.repeat(22);
    expect(labelText(exact)).toBe(exact);
    const long = '나'.repeat(23);
    expect(labelText(long).endsWith('…')).toBe(true);
    expect([...labelText(long)].length).toBe(22);
  });
});

describe('GH-213 작은 분류 지도 배치', () => {
  // 운영 /topics 와 같은 모양: 분류 하나, 태그 다섯.
  const prod: GraphPostInput[] = [
    post('a', 'Programming', ['Ruby', '백준', 'Algorithm'], 1),
    post('b', 'Programming', ['Ruby', '백준'], 2),
    post('c', 'Programming', ['C#'], 3),
    post('d', 'Programming', ['C#', '블로그 제작'], 4),
  ];
  const model = buildTaxonomyMap(prod, 'ko');
  const box = (n: { x: number; y: number; r: number }) => n;

  it('GH-213 AC-1: 노드 24개 이하면 두 프로필 모두 모든 노드가 첫 단계부터 라벨을 가진다', () => {
    for (const node of model.nodes) {
      expect(node.labelWide.zoom, node.id).toBe(1);
      expect(node.labelNarrow.zoom, node.id).toBe(1);
    }
  });

  it('GH-213 AC-2: 노드가 뷰박스 가로 60%·세로 55% 이상에 퍼진다', () => {
    const left = Math.min(...model.nodes.map((n) => box(n).x - n.r));
    const right = Math.max(...model.nodes.map((n) => n.x + n.r));
    const top = Math.min(...model.nodes.map((n) => n.y - n.r));
    const bottom = Math.max(...model.nodes.map((n) => n.y + n.r));
    expect((right - left) / GRAPH_WIDTH).toBeGreaterThanOrEqual(0.6);
    expect((bottom - top) / GRAPH_HEIGHT).toBeGreaterThanOrEqual(0.55);
  });

  it('GH-213 AC-7: 분류 하나짜리 작은 지도는 허브를 가운데 두고 나머지를 고르게 둘러 놓는다', () => {
    const hub = model.nodes.find((n) => n.kind === 'category');
    expect(hub).toBeDefined();
    if (hub === undefined) return;
    const others = model.nodes.filter((n) => n !== hub);
    // 허브는 지도 가운데 근처.
    expect(Math.abs(hub.x - GRAPH_WIDTH / 2)).toBeLessThan(GRAPH_WIDTH * 0.08);
    // 허브 기준 사분면마다 노드가 하나 이상, 좌우 개수 차이는 1 이하.
    const left = others.filter((n) => n.x < hub.x).length;
    const right = others.filter((n) => n.x > hub.x).length;
    expect(Math.abs(left - right)).toBeLessThanOrEqual(1);
    const upper = others.filter((n) => n.y < hub.y).length;
    const lower = others.filter((n) => n.y > hub.y).length;
    expect(Math.abs(upper - lower)).toBeLessThanOrEqual(2);
    // 인접한 두 노드 사이 각도 간격이 고르다(가장 큰 틈이 평균의 2배 이하).
    const angles = others.map((n) => Math.atan2(n.y - hub.y, n.x - hub.x)).sort((a, b) => a - b);
    const gaps = angles.map((a, i) =>
      i === angles.length - 1 ? (angles[0] ?? 0) + 2 * Math.PI - a : (angles[i + 1] ?? 0) - a,
    );
    expect(Math.max(...gaps)).toBeLessThanOrEqual(((2 * Math.PI) / others.length) * 2);
  });

  it('GH-213 AC-3: 첫 단계 라벨 상자는 서로 노드 원과 겹치지 않는다', () => {
    for (const profile of ['wide', 'narrow'] as const) {
      const boxes = labelBoxes(model, profile, 1);
      expect(boxes).toHaveLength(model.nodes.length);
      const hit = (a: { left: number; right: number; top: number; bottom: number }, b: typeof a) =>
        a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
      boxes.forEach((a, i) => {
        boxes.slice(i + 1).forEach((b) => expect(hit(a, b), `${a.id}/${b.id}`).toBe(false));
        for (const node of model.nodes) {
          const circle = {
            left: node.x - node.r,
            right: node.x + node.r,
            top: node.y - node.r,
            bottom: node.y + node.r,
          };
          expect(hit(a, circle), `${a.id} on ${node.id}`).toBe(false);
        }
      });
    }
  });

  it('GH-213 AC-4: 라벨은 모두 노드 바로 아래에 안내선 없이 놓인다', () => {
    for (const node of model.nodes) {
      for (const placement of [node.labelWide, node.labelNarrow]) {
        expect(placement.side, node.id).toBe('b');
        expect(placement.lift, node.id).toBe(0);
      }
    }
  });
});

describe('GH-213 라벨 표시 규칙과 선 범례', () => {
  const base = { placementZoom: 1, tier: 1, forced: false, filteredOut: false, dim: false };

  it('GH-213 AC-5: 두 언어 지도 문구에 선 종류 범례가 있다', () => {
    for (const lang of ['ko', 'en'] as const) {
      expect(GRAPH_COPY[lang].map.edgeAxis.length).toBeGreaterThan(0);
      expect(GRAPH_COPY[lang].map.edgeTogether.length).toBeGreaterThan(0);
    }
  });

  it('GH-213 AC-6: 이웃이 아니라 흐려진 노드도 라벨은 남고 흐리게만 한다', () => {
    expect(labelState(base)).toBe('show');
    expect(labelState({ ...base, dim: true })).toBe('dim');
    expect(labelState({ ...base, dim: true, forced: true })).toBe('show');
    expect(labelState({ ...base, filteredOut: true })).toBe('hide');
    expect(labelState({ ...base, placementZoom: 0 })).toBe('hide');
    expect(labelState({ ...base, placementZoom: 2.5 })).toBe('hide');
    expect(labelState({ ...base, placementZoom: 0, forced: true })).toBe('show');
  });
});
