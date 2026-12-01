import { describe, expect, it } from 'vitest';
import { detectCommunities } from './communities';
import { buildPostRelations, type GraphPostInput } from './relations';

function post(slug: string, over: Partial<GraphPostInput> = {}): GraphPostInput {
  return {
    slug,
    title: `title ${slug}`,
    description: `description ${slug}`,
    category: 'A',
    tags: ['t'],
    publishedAt: new Date('2026-01-01T00:00:00Z'),
    lang: 'ko',
    draft: false,
    body: '',
    ...over,
  };
}

function twoClusters(): GraphPostInput[] {
  const left = ['l1', 'l2', 'l3', 'l4'].map((slug) =>
    post(slug, {
      category: 'L',
      tags: ['alpha', 'beta'],
      series: 'left',
      seriesName: '왼쪽 시리즈',
      seriesOrder: Number(slug.slice(1)),
    }),
  );
  const right = ['r1', 'r2', 'r3', 'r4'].map((slug) =>
    post(slug, { category: 'R', tags: ['gamma', 'delta', 'ruby'] }),
  );
  return [
    ...left,
    ...right,
    post('solo', { category: 'S', tags: ['zzz'], title: 'qq ww', description: 'ee rr' }),
  ];
}

describe('NOR-269 군집 검출', () => {
  it('NOR-269 AC-10: 촘촘한 두 덩어리를 가르고 고립 노드는 군집 밖에 둔다', () => {
    const graph = buildPostRelations(twoClusters(), 'ko');
    const result = detectCommunities(graph);
    const community = (id: string) => result.assignment[graph.nodes.findIndex((n) => n.id === id)];

    expect(result.communities).toHaveLength(2);
    expect(community('l1')).toBe(community('l4'));
    expect(community('r1')).toBe(community('r4'));
    expect(community('l1')).not.toBe(community('r1'));
    expect(community('solo')).toBe(-1);

    const names = result.communities.map((c) => c.label);
    expect(names).toContainEqual({ kind: 'series', value: '왼쪽 시리즈' });
    expect(
      names.some((n) => n.kind === 'tag' && ['gamma', 'delta', 'ruby'].includes(n.value)),
    ).toBe(true);

    expect(detectCommunities(graph)).toEqual(result);
  });
});
