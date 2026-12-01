import { describe, expect, it } from 'vitest';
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

function edgeBetween(graph: ReturnType<typeof buildPostRelations>, a: string, b: string) {
  const ia = graph.nodes.findIndex((node) => node.id === a);
  const ib = graph.nodes.findIndex((node) => node.id === b);
  return graph.edges.find(
    (edge) =>
      (edge.source === ia && edge.target === ib) || (edge.source === ib && edge.target === ia),
  );
}

describe('NOR-269 관계 산정', () => {
  it('NOR-269 AC-1: 본문 링크는 가장 강한 신호이고 방향과 무관하게 한 간선이다', () => {
    const graph = buildPostRelations(
      [
        post('a', { category: 'X', tags: ['p'], body: 'see [b](/blog/b) and [b again](/blog/b)' }),
        post('b', { category: 'Y', tags: ['q'], body: 'back to [a](/blog/a)' }),
        post('c', { category: 'Z', tags: ['r'] }),
      ],
      'ko',
    );
    const edge = edgeBetween(graph, 'a', 'b');
    expect(edge?.kinds).toContain('link');
    expect(graph.edges.filter((e) => e.kinds.includes('link'))).toHaveLength(1);
    const others = graph.edges.filter((e) => !e.kinds.includes('link'));
    for (const other of others) expect(edge?.weight ?? 0).toBeGreaterThan(other.weight);
  });

  it('NOR-269 AC-2: 같은 시리즈는 간선이 되고 인접 순서가 더 강하다', () => {
    const graph = buildPostRelations(
      [
        post('s1', { series: 's', seriesOrder: 1, category: 'X', tags: ['a'] }),
        post('s2', { series: 's', seriesOrder: 2, category: 'Y', tags: ['b'] }),
        post('s3', { series: 's', seriesOrder: 3, category: 'Z', tags: ['c'] }),
      ],
      'ko',
    );
    const adjacent = edgeBetween(graph, 's1', 's2');
    const far = edgeBetween(graph, 's1', 's3');
    expect(adjacent?.kinds).toContain('series');
    expect(far?.kinds).toContain('series');
    expect(adjacent?.weight ?? 0).toBeGreaterThan(far?.weight ?? 0);
  });

  it('NOR-269 AC-3: 공유 태그는 IDF 로 보정된다(드문 태그가 더 강하다)', () => {
    const common = Array.from({ length: 10 }, (_, i) =>
      post(`c${i}`, { category: `K${i}`, tags: ['common', `own${i}`] }),
    );
    const graph = buildPostRelations(
      [
        ...common,
        post('r1', { category: 'R1', tags: ['rare', 'common'] }),
        post('r2', { category: 'R2', tags: ['rare', 'common'] }),
      ],
      'ko',
      { k: 20, maxDegree: 50 },
    );
    const rare = edgeBetween(graph, 'r1', 'r2');
    const shared = edgeBetween(graph, 'c0', 'c1');
    expect(rare?.weight ?? 0).toBeGreaterThan(shared?.weight ?? 0);
  });

  it('NOR-269 AC-4: 카테고리만 같은 쌍은 간선이 아니고, 같으면 점수만 조금 오른다', () => {
    const only = buildPostRelations([post('a', { tags: ['x'] }), post('b', { tags: ['y'] })], 'ko');
    expect(only.edges).toHaveLength(0);

    const same = buildPostRelations(
      [post('a', { tags: ['x', 'y', 'z'] }), post('b', { tags: ['x', 'y', 'w'] })],
      'ko',
    );
    const diff = buildPostRelations(
      [
        post('a', { category: 'P', tags: ['x', 'y', 'z'] }),
        post('b', { category: 'Q', tags: ['x', 'y', 'w'] }),
      ],
      'ko',
    );
    const gain =
      (edgeBetween(same, 'a', 'b')?.weight ?? 0) - (edgeBetween(diff, 'a', 'b')?.weight ?? 0);
    expect(gain).toBeGreaterThan(0);
    expect(gain).toBeLessThan(0.2);
  });

  it('NOR-269 AC-5: 제목·요약이 비슷하면 text 신호로 간선이 된다', () => {
    const graph = buildPostRelations(
      [
        post('a', {
          category: 'P',
          tags: ['x'],
          title: 'Cloudflare 배포 캐시 설정',
          description: '배포 캐시 무효화 도메인',
        }),
        post('b', {
          category: 'Q',
          tags: ['y'],
          title: 'Cloudflare 배포 캐시 설정 정리',
          description: '배포 캐시 무효화 도메인 인증서',
        }),
        post('c', {
          category: 'R',
          tags: ['z'],
          title: '독서 기록 습관',
          description: '책 읽는 시간 만들기',
        }),
      ],
      'ko',
    );
    const near = edgeBetween(graph, 'a', 'b');
    expect(near?.kinds).toContain('text');
    expect(edgeBetween(graph, 'a', 'c')).toBeUndefined();
  });

  it('NOR-269 AC-6: 노드마다 상위 k 이웃만 남기고 연결 상한을 넘지 않는다', () => {
    const posts = Array.from({ length: 40 }, (_, i) =>
      post(`p${i}`, { category: `K${i}`, tags: ['hub', ...(i % 2 === 0 ? ['even'] : ['odd'])] }),
    );
    const graph = buildPostRelations(posts, 'ko', { k: 3, maxDegree: 6 });
    expect(graph.edges.length).toBeLessThanOrEqual(posts.length * 3);
    const degree = new Map<number, number>();
    for (const edge of graph.edges) {
      degree.set(edge.source, (degree.get(edge.source) ?? 0) + 1);
      degree.set(edge.target, (degree.get(edge.target) ?? 0) + 1);
    }
    for (const value of degree.values()) expect(value).toBeLessThanOrEqual(6);
  });

  it('NOR-269 AC-7: 초안은 노드·간선·본문 링크 어디에도 나오지 않는다', () => {
    const graph = buildPostRelations(
      [
        post('pub', { body: '[secret](/blog/secret)', tags: ['x'] }),
        post('secret', { draft: true, tags: ['x'] }),
        post('other', { tags: ['x'] }),
      ],
      'ko',
    );
    expect(graph.nodes.map((node) => node.id)).not.toContain('secret');
    const ids = new Set(
      graph.edges.flatMap((e) => [graph.nodes[e.source]?.id, graph.nodes[e.target]?.id]),
    );
    expect(ids.has('secret')).toBe(false);
    expect(graph.edges.some((e) => e.kinds.includes('link'))).toBe(false);
  });

  it('NOR-269 AC-8: 언어별로 분리된다', () => {
    const posts = [
      post('ko-a', { tags: ['x'] }),
      post('ko-b', { tags: ['x'] }),
      post('en-a', { lang: 'en', tags: ['x'], body: '[ko](/blog/ko-a)' }),
      post('en-b', { lang: 'en', tags: ['x'] }),
    ];
    const ko = buildPostRelations(posts, 'ko');
    const en = buildPostRelations(posts, 'en');
    expect(ko.nodes.map((n) => n.id).sort()).toEqual(['ko-a', 'ko-b']);
    expect(en.nodes.map((n) => n.id).sort()).toEqual(['en-a', 'en-b']);
    expect(en.edges.some((e) => e.kinds.includes('link'))).toBe(false);
  });

  it('NOR-269 AC-9: 입력 순서가 달라도 결과가 같다', () => {
    const posts = Array.from({ length: 12 }, (_, i) =>
      post(`p${i}`, {
        category: i % 2 === 0 ? 'A' : 'B',
        tags: [`t${i % 3}`, `u${i % 4}`],
        body: i > 0 ? `[x](/blog/p${i - 1})` : '',
      }),
    );
    const forward = buildPostRelations(posts, 'ko');
    const reversed = buildPostRelations([...posts].reverse(), 'ko');
    expect(reversed).toEqual(forward);
  });

  it('NOR-269 AC-6: 연결 상한을 지켜도 똑같이 관련된 글이 고립되지 않는다', () => {
    const posts = Array.from({ length: 13 }, (_, i) =>
      post(`p${String(i).padStart(2, '0')}`, { category: `K${i}`, tags: ['same'] }),
    );
    const graph = buildPostRelations(posts, 'ko', { k: 3, maxDegree: 8 });
    expect(graph.nodes.every((node) => node.degree > 0)).toBe(true);
  });

  it('NOR-269 AC-1: 외부 주소와 코드 블록 안의 경로는 직접 링크로 세지 않는다', () => {
    const graph = buildPostRelations(
      [
        post('a', {
          category: 'X',
          tags: ['p'],
          body: 'see https://example.com/blog/b\n```\n/blog/c\n```',
        }),
        post('b', { category: 'Y', tags: ['q'] }),
        post('c', { category: 'Z', tags: ['r'] }),
      ],
      'ko',
    );
    expect(graph.edges).toHaveLength(0);
    const own = buildPostRelations(
      [
        post('a', { category: 'X', tags: ['p'], body: '[b](https://gze1206.net/blog/b)' }),
        post('b', { category: 'Y', tags: ['q'] }),
      ],
      'ko',
    );
    expect(own.edges[0]?.kinds).toContain('link');
  });
});
