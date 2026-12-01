/**
 * 탐색 그래프 조립 (NOR-269): 관계 → 군집 → 배치 → 라벨을 한 번에 계산해 클라이언트가 그리기만
 * 하면 되는 모델을 만든다. 빌드 타임에만 실행된다.
 */
import { detectCommunities, type CommunityLabel } from './communities';
import { assignLabels, GRAPH_HEIGHT, GRAPH_WIDTH, type LabelPlacement } from './labels';
import { layoutNodes } from './layout';
import { buildPostRelations, type GraphPostInput, type RelationKind } from './relations';
import type { PostLang } from '@gze1206/content-contract';

const PAD = 12;
const R_MIN = 5;
const R_MAX = 13;

export interface PostGraphNode {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly category: string;
  readonly tags: readonly string[];
  readonly series?: string | undefined;
  readonly seriesName?: string | undefined;
  readonly publishedAt: string;
  readonly degree: number;
  readonly strength: number;
  /** 군집 id. 고립이면 `-1`. */
  readonly community: number;
  readonly x: number;
  readonly y: number;
  readonly r: number;
  readonly labelWide: LabelPlacement;
  readonly labelNarrow: LabelPlacement;
}

interface PostGraphEdge {
  readonly source: number;
  readonly target: number;
  readonly weight: number;
  readonly kinds: readonly RelationKind[];
}

interface PostGraphCommunity {
  readonly id: number;
  readonly size: number;
  readonly label: CommunityLabel;
  /** 구성원 좌표의 중심과 퍼짐(요약 보기에서 한 덩어리로 그릴 때 쓴다). */
  readonly cx: number;
  readonly cy: number;
  readonly radius: number;
}

export interface PostGraphModel {
  readonly lang: PostLang;
  readonly width: number;
  readonly height: number;
  readonly nodes: readonly PostGraphNode[];
  readonly edges: readonly PostGraphEdge[];
  readonly communities: readonly PostGraphCommunity[];
  readonly maxWeight: number;
}

export function buildPostGraph(posts: readonly GraphPostInput[], lang: PostLang): PostGraphModel {
  const relations = buildPostRelations(posts, lang);
  const { assignment, communities } = detectCommunities(relations);
  const count = relations.nodes.length;

  const maxStrength = Math.max(0.0001, ...relations.nodes.map((node) => node.strength));
  // 글이 적으면 노드가 점처럼 작아 보이므로 조금 키운다.
  const sizeBoost = count >= 60 ? 1 : Math.min(1.5, Math.sqrt(60 / Math.max(count, 1)));
  const radius = relations.nodes.map(
    (node) =>
      (node.degree === 0
        ? R_MIN - 0.5
        : R_MIN + (R_MAX - R_MIN) * Math.sqrt(node.strength / maxStrength)) * sizeBoost,
  );

  const { x, y } = layoutNodes({
    width: GRAPH_WIDTH,
    height: GRAPH_HEIGHT,
    pad: PAD,
    radius,
    community: assignment,
    edges: relations.edges,
  });

  // 라벨 우선순위: 연결 세기, 시리즈의 첫 글, 최신 글.
  const dates = relations.nodes.map((node) => node.publishedAt).sort();
  const importance = relations.nodes.map((node, index) => {
    const recency = count <= 1 ? 0 : dates.indexOf(node.publishedAt) / (count - 1);
    const seriesHead = node.seriesName !== undefined && node.seriesOrder === 1 ? 0.6 : 0;
    return (assignment[index] === -1 ? 0 : node.strength) + seriesHead + recency * 0.4;
  });
  const anchors = relations.nodes.map((node, index) => ({
    x: x[index] ?? 0,
    y: y[index] ?? 0,
    r: radius[index] ?? R_MIN,
    title: node.title,
    importance: importance[index] ?? 0,
  }));
  const wide = assignLabels(anchors, 'wide');
  const narrow = assignLabels(anchors, 'narrow');

  const nodes: PostGraphNode[] = relations.nodes.map((node, index) => ({
    id: node.id,
    title: node.title,
    description: node.description,
    category: node.category,
    tags: node.tags,
    ...(node.series !== undefined ? { series: node.series } : {}),
    ...(node.seriesName !== undefined ? { seriesName: node.seriesName } : {}),
    publishedAt: node.publishedAt,
    degree: node.degree,
    strength: node.strength,
    community: assignment[index] ?? -1,
    x: x[index] ?? 0,
    y: y[index] ?? 0,
    r: Math.round((radius[index] ?? R_MIN) * 100) / 100,
    labelWide: wide[index] ?? { zoom: 0, side: 'b', lift: 0 },
    labelNarrow: narrow[index] ?? { zoom: 0, side: 'b', lift: 0 },
  }));

  const graphCommunities: PostGraphCommunity[] = communities.map((community) => {
    const points = community.members
      .map((member) => nodes[member])
      .filter((node) => node !== undefined);
    const cx = points.reduce((sum, node) => sum + node.x, 0) / Math.max(points.length, 1);
    const cy = points.reduce((sum, node) => sum + node.y, 0) / Math.max(points.length, 1);
    const spread = Math.max(
      0,
      ...points.map((node) => Math.hypot(node.x - cx, node.y - cy) + node.r),
    );
    return {
      id: community.id,
      size: community.size,
      label: community.label,
      cx: Math.round(cx * 100) / 100,
      cy: Math.round(cy * 100) / 100,
      radius: Math.round(spread * 100) / 100,
    };
  });

  return {
    lang,
    width: GRAPH_WIDTH,
    height: GRAPH_HEIGHT,
    nodes,
    edges: relations.edges.map((edge) => ({ ...edge })),
    communities: graphCommunities,
    maxWeight: Math.max(0, ...relations.edges.map((edge) => edge.weight)),
  };
}
