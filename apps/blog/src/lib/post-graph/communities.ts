/**
 * 군집 검출 (NOR-269).
 *
 * 가중 Louvain(모듈성 최대화)을 쓴다. 노드·이웃을 **항상 같은 순서**로 훑고 동점은 작은 번호가
 * 이기게 해서 같은 그래프는 같은 군집을 낸다. 글이 수백 편 이하라 가벼운 구현으로 충분하다.
 *
 * 연결이 하나도 없는 노드는 군집에 넣지 않는다(`-1`). 홀로 선 글마다 군집을 만들면 범례가
 * 한 글짜리 칩으로 가득 찬다.
 */
import type { RelationGraph } from './relations';

export type CommunityLabel =
  | { readonly kind: 'series'; readonly value: string }
  | { readonly kind: 'tag'; readonly value: string }
  | { readonly kind: 'category'; readonly value: string };

interface Community {
  /** 0 부터. 크기 내림차순이다. */
  readonly id: number;
  readonly size: number;
  /** 노드 인덱스(오름차순). */
  readonly members: readonly number[];
  readonly label: CommunityLabel;
}

interface CommunityResult {
  /** 노드 인덱스 → 군집 id. 고립 노드는 `-1`. */
  readonly assignment: readonly number[];
  readonly communities: readonly Community[];
}

type Adjacency = Map<number, number>[];

/** 한 수준의 지역 이동. 노드를 이웃 군집으로 옮겨 모듈성이 오르면 옮긴다. */
function localMoving(
  adjacency: Adjacency,
  selfLoops: readonly number[],
  totalWeight: number,
): number[] {
  const size = adjacency.length;
  const community = Array.from({ length: size }, (_, index) => index);
  const degree = adjacency.map((neighbours, index) => {
    let sum = (selfLoops[index] ?? 0) * 2;
    for (const weight of neighbours.values()) sum += weight;
    return sum;
  });
  const total = [...degree];
  const twoM = totalWeight * 2;
  if (twoM === 0) return community;

  for (let pass = 0; pass < 50; pass += 1) {
    let moved = false;
    for (let node = 0; node < size; node += 1) {
      const current = community[node] ?? node;
      const toCommunity = new Map<number, number>();
      for (const [neighbour, weight] of adjacency[node] ?? []) {
        const target = community[neighbour] ?? neighbour;
        toCommunity.set(target, (toCommunity.get(target) ?? 0) + weight);
      }
      const nodeDegree = degree[node] ?? 0;
      total[current] = (total[current] ?? 0) - nodeDegree;

      const gain = (target: number): number =>
        (toCommunity.get(target) ?? 0) - ((total[target] ?? 0) * nodeDegree) / twoM;
      let best = current;
      let bestGain = gain(current);
      for (const target of [...toCommunity.keys()].sort((a, b) => a - b)) {
        const candidate = gain(target);
        if (candidate > bestGain + 1e-12) {
          best = target;
          bestGain = candidate;
        }
      }
      total[best] = (total[best] ?? 0) + nodeDegree;
      if (best !== current) {
        community[node] = best;
        moved = true;
      }
    }
    if (!moved) break;
  }
  return community;
}

function louvain(
  nodeCount: number,
  edges: readonly { source: number; target: number; weight: number }[],
): number[] {
  let adjacency: Adjacency = Array.from({ length: nodeCount }, () => new Map());
  let selfLoops: number[] = new Array<number>(nodeCount).fill(0);
  let totalWeight = 0;
  for (const edge of edges) {
    adjacency[edge.source]?.set(
      edge.target,
      (adjacency[edge.source]?.get(edge.target) ?? 0) + edge.weight,
    );
    adjacency[edge.target]?.set(
      edge.source,
      (adjacency[edge.target]?.get(edge.source) ?? 0) + edge.weight,
    );
    totalWeight += edge.weight;
  }

  // 원래 노드가 지금 수준의 어느 노드에 속하는지.
  let membership = Array.from({ length: nodeCount }, (_, index) => index);

  for (let level = 0; level < 10; level += 1) {
    const community = localMoving(adjacency, selfLoops, totalWeight);
    const ids = [...new Set(community)].sort((a, b) => a - b);
    if (ids.length === adjacency.length) break;
    const renumber = new Map(ids.map((id, index) => [id, index]));
    const mapped = community.map((id) => renumber.get(id) ?? 0);
    membership = membership.map((node) => mapped[node] ?? 0);

    const nextAdjacency: Adjacency = ids.map(() => new Map());
    const nextSelf = new Array<number>(ids.length).fill(0);
    adjacency.forEach((neighbours, node) => {
      const from = mapped[node] ?? 0;
      nextSelf[from] = (nextSelf[from] ?? 0) + (selfLoops[node] ?? 0);
      for (const [neighbour, weight] of neighbours) {
        const to = mapped[neighbour] ?? 0;
        if (from === to) {
          // 무방향 간선이 양쪽에서 한 번씩 보이므로 절반만 더한다.
          nextSelf[from] = (nextSelf[from] ?? 0) + weight / 2;
        } else {
          nextAdjacency[from]?.set(to, (nextAdjacency[from]?.get(to) ?? 0) + weight);
        }
      }
    });
    adjacency = nextAdjacency;
    selfLoops = nextSelf;
  }
  return membership;
}

function chooseLabel(
  graph: RelationGraph,
  members: readonly number[],
  tagDocs: Map<string, number>,
): CommunityLabel {
  const nodes = members.map((index) => graph.nodes[index]).filter((node) => node !== undefined);

  const seriesCount = new Map<string, { count: number; name: string }>();
  for (const node of nodes) {
    if (node.series === undefined) continue;
    const entry = seriesCount.get(node.series) ?? {
      count: 0,
      name: node.seriesName ?? node.series,
    };
    entry.count += 1;
    seriesCount.set(node.series, entry);
  }
  const topSeries = [...seriesCount.entries()].sort(
    (a, b) => b[1].count - a[1].count || (a[0] < b[0] ? -1 : 1),
  )[0];
  if (
    topSeries !== undefined &&
    topSeries[1].count >= 2 &&
    topSeries[1].count >= nodes.length * 0.6
  ) {
    return { kind: 'series', value: topSeries[1].name };
  }

  const tagCount = new Map<string, number>();
  for (const node of nodes)
    for (const tag of node.tags) tagCount.set(tag, (tagCount.get(tag) ?? 0) + 1);
  const minCount = Math.min(2, nodes.length);
  const tags = [...tagCount.entries()]
    .filter(([, count]) => count >= minCount)
    .map(([tag, count]) => ({
      tag,
      score: count * Math.log(1 + graph.nodes.length / (tagDocs.get(tag) ?? 1)),
    }))
    .sort((a, b) => b.score - a.score || (a.tag < b.tag ? -1 : 1));
  if (tags[0] !== undefined) return { kind: 'tag', value: tags[0].tag };

  const categoryCount = new Map<string, number>();
  for (const node of nodes)
    categoryCount.set(node.category, (categoryCount.get(node.category) ?? 0) + 1);
  const category = [...categoryCount.entries()].sort(
    (a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1),
  )[0];
  return { kind: 'category', value: category?.[0] ?? '' };
}

export function detectCommunities(graph: RelationGraph): CommunityResult {
  const nodeCount = graph.nodes.length;
  const membership = louvain(nodeCount, graph.edges);

  const groups = new Map<number, number[]>();
  membership.forEach((group, node) => {
    if ((graph.nodes[node]?.degree ?? 0) === 0) return;
    const list = groups.get(group) ?? [];
    list.push(node);
    groups.set(group, list);
  });
  const ordered = [...groups.values()].sort(
    (a, b) => b.length - a.length || (a[0] ?? 0) - (b[0] ?? 0),
  );

  const tagDocs = new Map<string, number>();
  for (const node of graph.nodes)
    for (const tag of node.tags) tagDocs.set(tag, (tagDocs.get(tag) ?? 0) + 1);

  const assignment = new Array<number>(nodeCount).fill(-1);
  const communities = ordered.map((members, id): Community => {
    for (const member of members) assignment[member] = id;
    return { id, size: members.length, members, label: chooseLabel(graph, members, tagDocs) };
  });
  return { assignment, communities };
}
