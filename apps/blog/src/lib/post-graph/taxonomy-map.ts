/**
 * 카테고리·태그 관계 지도 (NOR-274).
 *
 * 탐색 페이지의 기본 보기다. 카테고리와 태그가 노드이고, 크기는 글 수, 간선은 함께 쓰인 빈도다.
 * 글 관계 그래프(NOR-269)의 결정적 배치·라벨 충돌 회피를 그대로 재사용하며, 카테고리를 군집의
 * 축으로 삼아 태그가 카테고리 둘레에 묶여 보이게 한다. 빌드 타임에만 계산한다.
 */
import type { PostLang } from '@gze1206/content-contract';
import { toSlug } from '../slug';
import { assignLabels, GRAPH_HEIGHT, GRAPH_WIDTH, type LabelPlacement } from './labels';
import { layoutNodes } from './layout';
import type { GraphPostInput } from './relations';

const PAD = 12;
const TAG_EDGE_MIN = 0.25;
const TAG_NEIGHBOURS = 3;
const CATEGORIES_PER_TAG = 2;
const MAX_LISTED_POSTS = 40;

type TaxonomyKind = 'category' | 'tag';

interface TaxonomyPost {
  readonly id: string;
  readonly title: string;
  readonly publishedAt: string;
}

export interface TaxonomyNode {
  readonly id: string;
  readonly kind: TaxonomyKind;
  /** 원래 이름(카테고리·태그 표기). */
  readonly name: string;
  /** 화면에 그리는 이름. 태그는 `#` 을 붙인다. 라벨 배치가 이 값을 읽는다. */
  readonly title: string;
  readonly slug: string;
  readonly count: number;
  /** 카테고리 군집 번호. 카테고리는 자기 군집, 태그는 글이 가장 많은 카테고리의 군집. */
  readonly community: number;
  readonly x: number;
  readonly y: number;
  readonly r: number;
  readonly labelWide: LabelPlacement;
  readonly labelNarrow: LabelPlacement;
  /** 최신 글 순. 많으면 앞쪽만 싣는다(`count` 는 전체 수). */
  readonly posts: readonly TaxonomyPost[];
}

interface TaxonomyEdge {
  readonly source: number;
  readonly target: number;
  readonly weight: number;
  readonly kind: 'category-tag' | 'tag-tag';
}

export interface TaxonomyMapModel {
  readonly lang: PostLang;
  readonly width: number;
  readonly height: number;
  readonly nodes: readonly TaxonomyNode[];
  readonly edges: readonly TaxonomyEdge[];
  readonly maxWeight: number;
}

const byCode = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

function isoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function buildTaxonomyMap(
  posts: readonly GraphPostInput[],
  lang: PostLang,
): TaxonomyMapModel {
  const visible = posts
    .filter((post) => !post.draft && post.lang === lang)
    .sort((a, b) => byCode(a.slug, b.slug));

  // 이름 → 그 이름을 쓴 글(slug 오름차순).
  const categoryPosts = new Map<string, GraphPostInput[]>();
  const tagPosts = new Map<string, GraphPostInput[]>();
  const push = (map: Map<string, GraphPostInput[]>, key: string, post: GraphPostInput): void => {
    const list = map.get(key) ?? [];
    if (!list.includes(post)) list.push(post);
    map.set(key, list);
  };
  for (const post of visible) {
    push(categoryPosts, post.category, post);
    for (const tag of post.tags) push(tagPosts, tag, post);
  }

  // 큰 카테고리부터 군집 번호를 매긴다(배치에서 앵커 순서가 된다).
  const categories = [...categoryPosts.keys()].sort(byCode);
  const ranked = [...categories].sort(
    (a, b) =>
      (categoryPosts.get(b)?.length ?? 0) - (categoryPosts.get(a)?.length ?? 0) || byCode(a, b),
  );
  const tags = [...tagPosts.keys()].sort(byCode);
  const categoryIndex = new Map(ranked.map((name, index) => [name, index]));
  // 이름이 같은 카테고리·태그가 있어도 겹치지 않도록 종류를 접두어로 둔다.
  const nodeIndex = new Map<string, number>();
  categories.forEach((name, index) => nodeIndex.set(`c:${name}`, index));
  tags.forEach((name, index) => nodeIndex.set(`t:${name}`, categories.length + index));

  // 태그 → 카테고리별 함께 쓰인 글 수.
  const tagCategoryCount = (tag: string): Map<string, number> => {
    const counts = new Map<string, number>();
    for (const post of tagPosts.get(tag) ?? []) {
      counts.set(post.category, (counts.get(post.category) ?? 0) + 1);
    }
    return counts;
  };
  const homeOf = (tag: string): string => {
    let best = '';
    let bestCount = -1;
    for (const [category, count] of [...tagCategoryCount(tag)].sort((a, b) => byCode(a[0], b[0]))) {
      if (count > bestCount) {
        best = category;
        bestCount = count;
      }
    }
    return best;
  };

  const edges: { source: number; target: number; weight: number; kind: TaxonomyEdge['kind'] }[] =
    [];

  // 카테고리–태그: 코사인 정규화. 태그마다 상위 카테고리 몇 개만 남기되 홈 카테고리는 항상 둔다.
  tags.forEach((tag) => {
    const nTag = tagPosts.get(tag)?.length ?? 1;
    const home = homeOf(tag);
    const scored = [...tagCategoryCount(tag)]
      .map(([category, co]) => ({
        category,
        weight: co / Math.sqrt(nTag * (categoryPosts.get(category)?.length ?? 1)),
      }))
      .sort((a, b) => b.weight - a.weight || byCode(a.category, b.category));
    const kept = scored.slice(0, CATEGORIES_PER_TAG);
    if (!kept.some((entry) => entry.category === home)) {
      const homeEntry = scored.find((entry) => entry.category === home);
      if (homeEntry !== undefined) kept[kept.length - 1] = homeEntry;
    }
    for (const entry of kept) {
      const source = nodeIndex.get(`c:${entry.category}`);
      const target = nodeIndex.get(`t:${tag}`);
      if (source !== undefined && target !== undefined)
        edges.push({ source, target, weight: entry.weight, kind: 'category-tag' });
    }
  });

  // 태그–태그: 함께 쓰인 글 수의 코사인. 흔한 태그는 분모가 커져 약해진다(흔한 태그 보정).
  const cooccur = new Map<string, number>();
  for (const post of visible) {
    const own = [...new Set(post.tags)].sort(byCode);
    for (let i = 0; i < own.length; i += 1) {
      for (let j = i + 1; j < own.length; j += 1) {
        const key = `${own[i]}\u0000${own[j]}`;
        cooccur.set(key, (cooccur.get(key) ?? 0) + 1);
      }
    }
  }
  const candidates = new Map<string, { a: string; b: string; weight: number }[]>();
  const addCandidate = (tag: string, entry: { a: string; b: string; weight: number }): void => {
    const list = candidates.get(tag) ?? [];
    list.push(entry);
    candidates.set(tag, list);
  };
  for (const [key, co] of cooccur) {
    const [a, b] = key.split('\u0000') as [string, string];
    const weight = co / Math.sqrt((tagPosts.get(a)?.length ?? 1) * (tagPosts.get(b)?.length ?? 1));
    if (weight < TAG_EDGE_MIN) continue;
    addCandidate(a, { a, b, weight });
    addCandidate(b, { a, b, weight });
  }
  const keptTagEdges = new Map<string, { a: string; b: string; weight: number }>();
  for (const list of candidates.values()) {
    list.sort((x, y) => y.weight - x.weight || byCode(x.a + x.b, y.a + y.b));
    for (const entry of list.slice(0, TAG_NEIGHBOURS))
      keptTagEdges.set(`${entry.a}\u0000${entry.b}`, entry);
  }
  for (const entry of [...keptTagEdges.values()].sort((x, y) => byCode(x.a + x.b, y.a + y.b))) {
    const source = nodeIndex.get(`t:${entry.a}`);
    const target = nodeIndex.get(`t:${entry.b}`);
    if (source !== undefined && target !== undefined)
      edges.push({ source, target, weight: entry.weight, kind: 'tag-tag' });
  }

  // 반지름: 글 수의 제곱근에 비례. 글이 적으면 노드가 점처럼 작아 보이므로 조금 키운다.
  const total = categories.length + tags.length;
  const counts = [
    ...categories.map((name) => categoryPosts.get(name)?.length ?? 0),
    ...tags.map((name) => tagPosts.get(name)?.length ?? 0),
  ];
  const maxCount = Math.max(1, ...counts);
  const boost = total >= 60 ? 1 : Math.min(1.6, Math.sqrt(60 / Math.max(total, 1)));
  const radius = counts.map((count, index) => {
    const base = index < categories.length ? 9 : 5;
    const span = index < categories.length ? 9 : 8;
    return (base + span * Math.sqrt(count / maxCount)) * boost;
  });
  const community = [
    ...categories.map((name) => categoryIndex.get(name) ?? 0),
    ...tags.map((name) => categoryIndex.get(homeOf(name)) ?? 0),
  ];

  const { x, y } = layoutNodes({
    width: GRAPH_WIDTH,
    height: GRAPH_HEIGHT,
    pad: PAD,
    radius,
    community,
    edges,
  });

  const degree = new Array<number>(total).fill(0);
  for (const edge of edges) {
    degree[edge.source] = (degree[edge.source] ?? 0) + 1;
    degree[edge.target] = (degree[edge.target] ?? 0) + 1;
  }
  const titles = [...categories, ...tags.map((name) => `#${name}`)];
  const anchors = titles.map((title, index) => ({
    x: x[index] ?? 0,
    y: y[index] ?? 0,
    r: radius[index] ?? 5,
    title,
    importance:
      (index < categories.length ? 100 : 0) + (counts[index] ?? 0) + (degree[index] ?? 0) * 0.1,
  }));
  const wide = assignLabels(anchors, 'wide');
  const narrow = assignLabels(anchors, 'narrow');

  const listPosts = (list: readonly GraphPostInput[]): TaxonomyPost[] =>
    [...list]
      .sort((a, b) => b.publishedAt.getTime() - a.publishedAt.getTime() || byCode(a.slug, b.slug))
      .slice(0, MAX_LISTED_POSTS)
      .map((post) => ({
        id: post.slug,
        title: post.title,
        publishedAt: isoDate(post.publishedAt),
      }));

  const nodes: TaxonomyNode[] = [...categories, ...tags].map((name, index) => {
    const isCategory = index < categories.length;
    const list = (isCategory ? categoryPosts.get(name) : tagPosts.get(name)) ?? [];
    return {
      id: `${isCategory ? 'c' : 't'}:${name}`,
      kind: isCategory ? 'category' : 'tag',
      name,
      title: titles[index] ?? name,
      slug: toSlug(name),
      count: list.length,
      community: community[index] ?? 0,
      x: x[index] ?? 0,
      y: y[index] ?? 0,
      r: Math.round((radius[index] ?? 5) * 100) / 100,
      labelWide: wide[index] ?? { zoom: 0, side: 'b', lift: 0 },
      labelNarrow: narrow[index] ?? { zoom: 0, side: 'b', lift: 0 },
      posts: listPosts(list),
    };
  });

  return {
    lang,
    width: GRAPH_WIDTH,
    height: GRAPH_HEIGHT,
    nodes,
    edges: edges.map((edge) => ({ ...edge, weight: Math.round(edge.weight * 1000) / 1000 })),
    maxWeight: Math.max(0, ...edges.map((edge) => edge.weight)),
  };
}
