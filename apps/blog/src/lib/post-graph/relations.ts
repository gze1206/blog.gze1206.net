/**
 * 글 사이의 관계 산정 (NOR-269).
 *
 * 기존 탐색 지도는 카테고리·태그의 이분 그래프라 글끼리의 관계를 말하지 못했다. 여기서는 글을 노드로
 * 두고, 서로 다른 신호를 가중해 합친 점수로 간선을 만든 뒤 **희소하게** 줄인다. 모두 빌드 타임에
 * 한 번 계산하며, 같은 입력은 입력 순서와 상관없이 같은 결과를 낸다.
 *
 * 신호의 세기: 직접 링크 > 시리즈 > 공유 태그(IDF 보정) > 내용 유사도 > 카테고리.
 * 카테고리 하나만 같은 쌍은 임계값에 못 미쳐 간선이 되지 않는다. 카테고리는 "이미 이어진 쌍"을
 * 조금 더 끌어당기는 약한 신호다.
 */
import type { PostLang } from '@gze1206/content-contract';

export interface GraphPostInput {
  readonly slug: string;
  readonly title: string;
  readonly description: string;
  readonly category: string;
  readonly tags: readonly string[];
  readonly series?: string | undefined;
  readonly seriesName?: string | undefined;
  readonly seriesOrder?: number | undefined;
  readonly publishedAt: Date;
  readonly lang: PostLang;
  readonly draft: boolean;
  /** 원본 본문. 직접 링크를 찾는 데만 쓰고 결과에는 싣지 않는다. */
  readonly body?: string | undefined;
}

export type RelationKind = 'link' | 'series' | 'tag' | 'text' | 'category';

interface RelationNode {
  /** 글 slug. 언어 안에서 유일하다. */
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly category: string;
  readonly tags: readonly string[];
  readonly series?: string | undefined;
  readonly seriesName?: string | undefined;
  readonly seriesOrder?: number | undefined;
  /** `YYYY-MM-DD`(UTC). */
  readonly publishedAt: string;
  /** 연결된 간선 수. */
  readonly degree: number;
  /** 연결된 간선 가중치의 합. 노드 크기·라벨 우선순위의 바탕이다. */
  readonly strength: number;
}

interface RelationEdge {
  /** 노드 배열의 인덱스. 항상 `source < target`. */
  readonly source: number;
  readonly target: number;
  readonly weight: number;
  readonly kinds: readonly RelationKind[];
}

export interface RelationGraph {
  /** slug 오름차순. 입력 순서와 무관하다. */
  readonly nodes: readonly RelationNode[];
  /** `source`, `target` 오름차순. */
  readonly edges: readonly RelationEdge[];
}

interface RelationOptions {
  /** 노드마다 남기는 상위 이웃 수. */
  readonly k?: number;
  /** 이 점수 미만의 쌍은 간선이 아니다. */
  readonly minScore?: number;
  /** 한 노드의 연결 상한(직접 링크는 제외하고 약한 것부터 지운다). */
  readonly maxDegree?: number;
}

const SIGNAL_WEIGHTS = {
  link: 1,
  series: 0.8,
  tag: 0.6,
  text: 0.5,
  category: 0.12,
} as const;

const SERIES_FAR = 0.7;
const DEFAULTS = { k: 3, minScore: 0.2, maxDegree: 8 } as const;

// 우리 사이트 주소이거나 상대 경로일 때만 센다. 외부 주소의 `/blog/x` 는 앞 글자가 있어 걸러진다.
const LINK_PATTERN =
  /(?:https?:\/\/(?:www\.)?gze1206\.net|(?<![\w.:/-]))(?:\/en)?\/blog\/([a-z0-9][a-z0-9-]*)/g;

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function extractLinkedSlugs(body: string | undefined): Set<string> {
  const slugs = new Set<string>();
  if (body === undefined) return slugs;
  // 코드 블록 안의 예시 경로는 링크가 아니다.
  for (const match of body.replace(/```[\s\S]*?```/g, '').matchAll(LINK_PATTERN)) {
    const slug = match[1];
    if (slug !== undefined) slugs.add(slug);
  }
  return slugs;
}

const HANGUL = /[ᄀ-ᇿ㄰-㆏가-힯]/;

/** 한글은 조사가 붙어 어절이 달라지므로 문자 2-gram 으로, 그 밖은 단어로 쪼갠다. */
function tokenize(text: string): string[] {
  const tokens: string[] = [];
  for (const word of text.toLowerCase().split(/[^\p{L}\p{N}]+/u)) {
    if (word.length < 2) continue;
    if (HANGUL.test(word)) {
      for (let i = 0; i < word.length - 1; i += 1) tokens.push(word.slice(i, i + 2));
    } else {
      tokens.push(word);
    }
  }
  return tokens;
}

type Vector = Map<string, number>;

function tfidfVectors(texts: readonly string[]): Vector[] {
  const documents = texts.map((text) => {
    const counts = new Map<string, number>();
    for (const token of tokenize(text)) counts.set(token, (counts.get(token) ?? 0) + 1);
    return counts;
  });
  const df = new Map<string, number>();
  for (const counts of documents)
    for (const token of counts.keys()) df.set(token, (df.get(token) ?? 0) + 1);

  return documents.map((counts) => {
    const vector: Vector = new Map();
    let norm = 0;
    for (const [token, count] of counts) {
      // 모든 문서에 나오는 낱말은 구별력이 없으므로 0 이다.
      const weight = (1 + Math.log(count)) * Math.log(documents.length / (df.get(token) ?? 1));
      if (weight <= 0) continue;
      vector.set(token, weight);
      norm += weight * weight;
    }
    const scale = norm === 0 ? 0 : 1 / Math.sqrt(norm);
    for (const [token, weight] of vector) vector.set(token, weight * scale);
    return vector;
  });
}

function cosine(a: Vector, b: Vector): number {
  const [small, large] = a.size <= b.size ? [a, b] : [b, a];
  let dot = 0;
  for (const [token, weight] of small) dot += weight * (large.get(token) ?? 0);
  return dot;
}

/**
 * 한 언어의 노출 대상 글로 관계 그래프를 만든다. 초안과 다른 언어 글은 노드에도, 링크의
 * 도착점에도 쓰지 않는다.
 */
export function buildPostRelations(
  input: readonly GraphPostInput[],
  lang: PostLang,
  options: RelationOptions = {},
): RelationGraph {
  const k = options.k ?? DEFAULTS.k;
  const minScore = options.minScore ?? DEFAULTS.minScore;
  const maxDegree = options.maxDegree ?? DEFAULTS.maxDegree;

  const posts = input
    .filter((post) => !post.draft && post.lang === lang)
    .sort((a, b) => (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
  const count = posts.length;

  // 태그 IDF: 흔한 태그일수록 작다. 모든 글이 가진 태그도 0 이 되지 않게 1 을 더한다.
  const tagDf = new Map<string, number>();
  for (const post of posts)
    for (const tag of new Set(post.tags)) tagDf.set(tag, (tagDf.get(tag) ?? 0) + 1);
  const idf = (tag: string): number => Math.log(1 + count / (tagDf.get(tag) ?? 1));

  const linked = posts.map((post) => extractLinkedSlugs(post.body));
  const vectors = tfidfVectors(
    posts.map((post) => `${post.title} ${post.title} ${post.description}`),
  );

  interface Candidate {
    readonly source: number;
    readonly target: number;
    score: number;
    readonly kinds: RelationKind[];
    readonly isLink: boolean;
  }
  const candidates: Candidate[] = [];

  for (let i = 0; i < count; i += 1) {
    const a = posts[i];
    if (a === undefined) continue;
    const tagsA = new Set(a.tags);
    for (let j = i + 1; j < count; j += 1) {
      const b = posts[j];
      if (b === undefined) continue;
      let score = 0;
      const kinds: RelationKind[] = [];

      const isLink = linked[i]?.has(b.slug) === true || linked[j]?.has(a.slug) === true;
      if (isLink) {
        score += SIGNAL_WEIGHTS.link;
        kinds.push('link');
      }

      if (a.series !== undefined && a.series === b.series) {
        const adjacent =
          a.seriesOrder !== undefined &&
          b.seriesOrder !== undefined &&
          Math.abs(a.seriesOrder - b.seriesOrder) === 1;
        score += SIGNAL_WEIGHTS.series * (adjacent ? 1 : SERIES_FAR);
        kinds.push('series');
      }

      const tagsB = new Set(b.tags);
      let shared = 0;
      let union = 0;
      for (const tag of tagsA) {
        union += idf(tag);
        if (tagsB.has(tag)) shared += idf(tag);
      }
      for (const tag of tagsB) if (!tagsA.has(tag)) union += idf(tag);
      if (shared > 0 && union > 0) {
        score += SIGNAL_WEIGHTS.tag * (shared / union);
        kinds.push('tag');
      }

      const similarity = cosine(vectors[i] ?? new Map(), vectors[j] ?? new Map());
      if (similarity > 0.05) {
        score += SIGNAL_WEIGHTS.text * similarity;
        kinds.push('text');
      }

      if (a.category === b.category) {
        score += SIGNAL_WEIGHTS.category;
        kinds.push('category');
      }

      if (score >= minScore) candidates.push({ source: i, target: j, score, kinds, isLink });
    }
  }

  // 희소화 1: 노드마다 점수 상위 k 이웃. 어느 한쪽의 상위 k 에 들면 남긴다.
  const incident: Candidate[][] = Array.from({ length: count }, () => []);
  for (const candidate of candidates) {
    incident[candidate.source]?.push(candidate);
    incident[candidate.target]?.push(candidate);
  }
  const kept = new Set<Candidate>(candidates.filter((candidate) => candidate.isLink));
  incident.forEach((list, self) => {
    // 동점이면 자기 번호에서 순환 거리가 가까운 쪽. 번호가 앞선 글로만 쏠리는 것을 막는다.
    const ring = (candidate: Candidate): number =>
      ((candidate.source === self ? candidate.target : candidate.source) - self + count) % count;
    list.sort((x, y) => y.score - x.score || ring(x) - ring(y));
    for (const candidate of list.slice(0, k)) kept.add(candidate);
  });

  // 희소화 2: 허브 하나에 모든 것이 몰리지 않게 연결 상한을 둔다. 직접 링크는 저자가 직접 이은 관계라 지우지 않는다.
  const degree = new Array<number>(count).fill(0);
  for (const candidate of kept) {
    degree[candidate.source] = (degree[candidate.source] ?? 0) + 1;
    degree[candidate.target] = (degree[candidate.target] ?? 0) + 1;
  }
  const removable = [...kept]
    .filter((candidate) => !candidate.isLink)
    .sort((x, y) => x.score - y.score || y.source - x.source || y.target - x.target);
  for (const candidate of removable) {
    const over =
      (degree[candidate.source] ?? 0) > maxDegree || (degree[candidate.target] ?? 0) > maxDegree;
    // 지우면 한쪽 글이 고립되는 간선은 남긴다. 상한보다 연결이 끊기는 쪽이 더 나쁘다.
    const safe = (degree[candidate.source] ?? 0) > 1 && (degree[candidate.target] ?? 0) > 1;
    if (over && safe) {
      kept.delete(candidate);
      degree[candidate.source] = (degree[candidate.source] ?? 0) - 1;
      degree[candidate.target] = (degree[candidate.target] ?? 0) - 1;
    }
  }

  const edges: RelationEdge[] = [...kept]
    .sort((x, y) => x.source - y.source || x.target - y.target)
    .map((candidate) => ({
      source: candidate.source,
      target: candidate.target,
      weight: round3(candidate.score),
      kinds: candidate.kinds,
    }));

  const strength = new Array<number>(count).fill(0);
  const finalDegree = new Array<number>(count).fill(0);
  for (const edge of edges) {
    strength[edge.source] = (strength[edge.source] ?? 0) + edge.weight;
    strength[edge.target] = (strength[edge.target] ?? 0) + edge.weight;
    finalDegree[edge.source] = (finalDegree[edge.source] ?? 0) + 1;
    finalDegree[edge.target] = (finalDegree[edge.target] ?? 0) + 1;
  }

  const nodes: RelationNode[] = posts.map((post, index) => ({
    id: post.slug,
    title: post.title,
    description: post.description,
    category: post.category,
    tags: [...new Set(post.tags)],
    ...(post.series !== undefined ? { series: post.series } : {}),
    ...(post.seriesName !== undefined ? { seriesName: post.seriesName } : {}),
    ...(post.seriesOrder !== undefined ? { seriesOrder: post.seriesOrder } : {}),
    publishedAt: post.publishedAt.toISOString().slice(0, 10),
    degree: finalDegree[index] ?? 0,
    strength: round3(strength[index] ?? 0),
  }));

  return { nodes, edges };
}
