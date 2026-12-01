/**
 * 라벨 배치 (NOR-269).
 *
 * 모든 노드에 이름을 달면 겹쳐서 아무것도 읽을 수 없다. 그래서 **중요한 노드부터** 놓되 이미 놓인
 * 라벨·노드 원과 겹치면 건너뛰고, 건너뛴 라벨은 확대 단계가 오를 때 자리가 나는 만큼 나타나게 한다.
 *
 * 라벨 글자는 화면에서 항상 같은 크기(px)로 보인다. 그래서 그래프 좌표에서 차지하는 자리는
 * `글자 크기 / (표시 배율 × 확대)` 로 줄어든다. 표시 배율은 화면 폭마다 다르므로(데스크톱 약 0.9,
 * 모바일 약 0.36) **프로필별로 따로** 계산해 둔다. 클라이언트는 결과를 읽어 그리기만 한다.
 */

type LabelSide = 'b' | 't' | 'r' | 'l' | 'br' | 'bl' | 'tr' | 'tl';
export type LabelProfile = 'wide' | 'narrow';

export interface LabelPlacement {
  /** 이 확대 배율부터 보인다. `0` 이면 호버·포커스 때만 보인다. */
  readonly zoom: number;
  readonly side: LabelSide;
  /** 0 이면 노드에 붙고, 1·2 면 노드에서 그만큼 떨어져 놓이며 안내선으로 잇는다. */
  readonly lift: 0 | 1 | 2;
}

export const LABEL_ZOOMS = [1, 1.6, 2.5, 4] as const;

export const LABEL_PROFILES = {
  /** 데스크톱: 뷰박스 1000 이 800px 이상으로 그려진다(그보다 작으면 narrow). 넉넉하게 0.8 로 잡는다. */
  wide: { scale: 0.8, share: 0.24 },
  /** 모바일: 뷰박스 1000 이 약 350px 로 그려진다. 기본 라벨은 일부 허브만. */
  narrow: { scale: 0.36, share: 0.1 },
} as const satisfies Record<string, { scale: number; share: number }>;

/** 뷰박스 크기. 배치와 라벨이 같은 값을 쓴다. */
export const GRAPH_WIDTH = 1000;
export const GRAPH_HEIGHT = 640;
const EDGE_MARGIN = 4;

const FONT_PX = 11;
const LABEL_HEIGHT_PX = 14;
const LABEL_MAX_CHARS = 22;
const GAP_PX = 2;
const SMALL_GRAPH = 24;

export function labelText(title: string): string {
  const chars = [...title];
  return chars.length <= LABEL_MAX_CHARS
    ? title
    : `${chars
        .slice(0, LABEL_MAX_CHARS - 1)
        .join('')
        .trimEnd()}…`;
}

function labelWidthPx(text: string): number {
  let units = 0;
  for (const character of text) {
    units += /[ᄀ-ᇿ㄰-㆏가-힯぀-ヿ一-鿿]/.test(character) ? 1 : 0.58;
  }
  return units * FONT_PX + 6;
}

interface Box {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

interface Anchor {
  readonly x: number;
  readonly y: number;
  readonly r: number;
  readonly title: string;
}

export function labelRect(
  node: Anchor,
  side: LabelSide,
  lift: number,
  profile: LabelProfile,
  zoom: number,
): Box {
  const unit = 1 / (LABEL_PROFILES[profile].scale * zoom);
  const width = labelWidthPx(labelText(node.title)) * unit;
  const height = LABEL_HEIGHT_PX * unit;
  const offset = node.r + GAP_PX * unit + lift * height * 1.8;
  // 위·아래 라벨은 가장자리에서 잘리지 않게 옆으로 밀어 화면 안에 둔다.
  const centred = Math.min(
    GRAPH_WIDTH - EDGE_MARGIN - width / 2,
    Math.max(EDGE_MARGIN + width / 2, node.x),
  );
  switch (side) {
    case 'b':
      return {
        left: centred - width / 2,
        right: centred + width / 2,
        top: node.y + offset,
        bottom: node.y + offset + height,
      };
    case 't':
      return {
        left: centred - width / 2,
        right: centred + width / 2,
        top: node.y - offset - height,
        bottom: node.y - offset,
      };
    case 'r':
      return {
        left: node.x + offset,
        right: node.x + offset + width,
        top: node.y - height / 2,
        bottom: node.y + height / 2,
      };
    case 'l':
      return {
        left: node.x - offset - width,
        right: node.x - offset,
        top: node.y - height / 2,
        bottom: node.y + height / 2,
      };
    case 'br':
      return {
        left: node.x + offset * 0.7,
        right: node.x + offset * 0.7 + width,
        top: node.y + offset * 0.7,
        bottom: node.y + offset * 0.7 + height,
      };
    case 'bl':
      return {
        left: node.x - offset * 0.7 - width,
        right: node.x - offset * 0.7,
        top: node.y + offset * 0.7,
        bottom: node.y + offset * 0.7 + height,
      };
    case 'tr':
      return {
        left: node.x + offset * 0.7,
        right: node.x + offset * 0.7 + width,
        top: node.y - offset * 0.7 - height,
        bottom: node.y - offset * 0.7,
      };
    default:
      return {
        left: node.x - offset * 0.7 - width,
        right: node.x - offset * 0.7,
        top: node.y - offset * 0.7 - height,
        bottom: node.y - offset * 0.7,
      };
  }
}

function overlaps(a: Box, b: Box): boolean {
  return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
}

const SIDES: readonly LabelSide[] = ['b', 't', 'r', 'l', 'br', 'bl', 'tr', 'tl'];

interface LabelInput extends Anchor {
  /** 클수록 먼저 라벨을 받는다. */
  readonly importance: number;
}

/** 노드마다 라벨이 처음 나타나는 확대 배율과 놓일 방향을 정한다. 같은 입력은 같은 결과다. */
export function assignLabels(
  nodes: readonly LabelInput[],
  profile: LabelProfile,
): LabelPlacement[] {
  const result: LabelPlacement[] = nodes.map(() => ({ zoom: 0, side: 'b', lift: 0 }));
  const order = nodes
    .map((_, index) => index)
    .sort((a, b) => (nodes[b]?.importance ?? 0) - (nodes[a]?.importance ?? 0) || a - b);
  const circles: Box[] = nodes.map((node) => ({
    left: node.x - node.r,
    right: node.x + node.r,
    top: node.y - node.r,
    bottom: node.y + node.r,
  }));
  const share = LABEL_PROFILES[profile].share;
  // 노드가 적으면(24개 이하) 이름을 전부 보여 준다. 붐비지 않는데 감출 이유가 없다.
  const firstTierCap =
    nodes.length <= SMALL_GRAPH ? nodes.length : Math.max(4, Math.round(nodes.length * share));
  const inside = (box: Box): boolean =>
    box.left >= EDGE_MARGIN &&
    box.top >= EDGE_MARGIN &&
    box.right <= GRAPH_WIDTH - EDGE_MARGIN &&
    box.bottom <= GRAPH_HEIGHT - EDGE_MARGIN;

  for (const zoom of LABEL_ZOOMS) {
    const placed: { readonly index: number; readonly box: Box }[] = [];
    // 앞 단계에서 이미 보이던 라벨을 같은 방향으로 먼저 놓는다. 줄어든 상자라 그대로 들어간다.
    for (const index of order) {
      const placement = result[index];
      const node = nodes[index];
      if (placement === undefined || node === undefined || placement.zoom === 0) continue;
      placed.push({ index, box: labelRect(node, placement.side, placement.lift, profile, zoom) });
    }
    const shownBefore = placed.length;
    let added = 0;

    for (const index of order) {
      const placement = result[index];
      const node = nodes[index];
      if (placement === undefined || node === undefined || placement.zoom !== 0) continue;
      if (zoom === LABEL_ZOOMS[0] && shownBefore + added >= firstTierCap) break;

      // 붙여서 놓을 자리가 없으면 안내선으로 이어 떨어뜨린다. 허브는 붐비는 군집 한가운데라 대개 이 경우다.
      const lifts = [0, 1, 2] as const;
      search: for (const lift of lifts) {
        for (const side of SIDES) {
          const box = labelRect(node, side, lift, profile, zoom);
          if (!inside(box)) continue;
          const clashesLabel = placed.some((other) => overlaps(box, other.box));
          const clashesCircle = circles.some((circle) => overlaps(box, circle));
          if (clashesLabel || clashesCircle) continue;
          result[index] = { zoom, side, lift };
          placed.push({ index, box });
          added += 1;
          break search;
        }
      }
    }
  }
  return result;
}

interface LabeledNode extends Anchor {
  readonly id: string;
  readonly labelWide: LabelPlacement;
  readonly labelNarrow: LabelPlacement;
}

interface LabelBox extends Box {
  readonly id: string;
}

/** 이 프로필·확대 배율에서 보이는 라벨 상자들. 측정과 테스트가 쓴다. */
export function labelBoxes(
  model: { readonly nodes: readonly LabeledNode[] },
  profile: LabelProfile,
  zoom: number,
): LabelBox[] {
  const boxes: LabelBox[] = [];
  for (const node of model.nodes) {
    const placement = profile === 'wide' ? node.labelWide : node.labelNarrow;
    if (placement.zoom === 0 || placement.zoom > zoom) continue;
    boxes.push({ id: node.id, ...labelRect(node, placement.side, placement.lift, profile, zoom) });
  }
  return boxes;
}
