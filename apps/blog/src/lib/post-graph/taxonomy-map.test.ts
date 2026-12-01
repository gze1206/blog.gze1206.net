import { describe, expect, it } from 'vitest';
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
