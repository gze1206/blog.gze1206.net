/**
 * 카테고리·태그 관계 지도 (NOR-274). 탐색 페이지의 기본 보기다.
 * 카테고리를 축으로 태그가 묶여 보이고, 노드를 고르면 그 분류의 글 목록과 글 관계 그래프로
 * 이어지는 단추가 나타난다. 확대·이동·키보드·대체 목록은 글 관계 그래프와 같은 규칙을 쓴다.
 */
import { useMemo, useRef, useState } from 'react';
import type { GraphCopy } from '../lib/post-graph/graph-copy';
import {
  labelState,
  nextNodeInDirection,
  toScreenAnchor,
  toScreenRect,
  type Direction,
  type GraphFilter,
} from '../lib/post-graph/graph-view';
import {
  LABEL_PROFILES,
  LABEL_ZOOMS,
  labelRect,
  labelText,
  type LabelProfile,
} from '../lib/post-graph/labels';
import type { TaxonomyMapModel, TaxonomyNode } from '../lib/post-graph/taxonomy-map';
import { categoryPath, postPath, tagPath } from '../lib/routes';
import GraphTooltip from './GraphTooltip';
import { useGraphViewport } from './use-graph-viewport';

interface Props {
  readonly model: TaxonomyMapModel;
  readonly copy: GraphCopy;
  /** 글 관계 그래프로 넘어가 이 분류로 필터한다. */
  readonly onShowPosts: (filter: Partial<GraphFilter>) => void;
}

const COLOR_COUNT = 8;
const FONT_PX = 11;
const KEY_DIRECTIONS: Record<string, Direction> = {
  ArrowLeft: 'left',
  ArrowRight: 'right',
  ArrowUp: 'up',
  ArrowDown: 'down',
};
const colorOf = (community: number): string => `c${community % COLOR_COUNT}`;

export default function TaxonomyMap({ model, copy, onShowPosts }: Props) {
  const rootRef = useRef<HTMLElement>(null);
  const nodeRefs = useRef<(SVGGElement | null)[]>([]);
  const { nodes, edges, width, height, lang } = model;
  const text = copy.map;

  const { svgRef, dragged, transform, scale, zoomBy, resetView, ensureVisible, pointerHandlers } =
    useGraphViewport({ width, height, interactive: true, rootRef });

  const [selected, setSelected] = useState<number | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  const [focused, setFocused] = useState<number | null>(null);
  const [community, setCommunity] = useState<number | null>(null);

  const neighbours = useMemo(() => {
    const map = new Map<number, { index: number; weight: number }[]>();
    for (const edge of edges) {
      for (const [from, to] of [
        [edge.source, edge.target],
        [edge.target, edge.source],
      ] as const) {
        const list = map.get(from) ?? [];
        list.push({ index: to, weight: edge.weight });
        map.set(from, list);
      }
    }
    for (const list of map.values()) list.sort((a, b) => b.weight - a.weight || a.index - b.index);
    return map;
  }, [edges]);

  const categories = useMemo(
    () =>
      nodes.map((node, index) => ({ node, index })).filter(({ node }) => node.kind === 'category'),
    [nodes],
  );
  const enabled = useMemo(() => {
    const set = new Set<number>();
    nodes.forEach((node, index) => {
      if (community === null || node.community === community) set.add(index);
    });
    return set;
  }, [nodes, community]);

  const focusIndex = hover ?? focused ?? selected;
  const focusSet = useMemo(() => {
    if (focusIndex === null) return null;
    return new Set<number>([focusIndex, ...(neighbours.get(focusIndex) ?? []).map((n) => n.index)]);
  }, [neighbours, focusIndex]);

  const profile: LabelProfile = scale >= 0.8 ? 'wide' : 'narrow';
  const tier = [...LABEL_ZOOMS].reverse().find((z) => z <= transform.k + 1e-6) ?? 1;
  const tabStop =
    selected ?? categories.find(({ index }) => enabled.has(index))?.index ?? [...enabled][0] ?? 0;

  const select = (index: number | null) => {
    // 필터에서 빠진 노드를 고르면(관련 태그 버튼 등) 필터를 풀어 선택과 라벨이 사라지지 않게 한다.
    if (index !== null && !enabled.has(index)) setCommunity(null);
    setSelected(index);
    const node = index === null ? undefined : nodes[index];
    if (node !== undefined) ensureVisible(node.x, node.y);
  };

  const hrefOf = (node: TaxonomyNode): string | null =>
    lang !== 'ko' ? null : node.kind === 'category' ? categoryPath(node.slug) : tagPath(node.slug);

  const onNodeKeyDown = (event: React.KeyboardEvent<SVGGElement>, index: number) => {
    const direction = KEY_DIRECTIONS[event.key];
    if (direction !== undefined) {
      event.preventDefault();
      const target = nextNodeInDirection(nodes, index, direction, enabled);
      if (target !== index) {
        const node = nodes[target];
        if (node !== undefined) ensureVisible(node.x, node.y);
        nodeRefs.current[target]?.focus();
      }
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      select(index === selected ? null : index);
    } else if (event.key === 'Escape') {
      setSelected(null);
    } else if (event.key === '+' || event.key === '=') zoomBy(1.6);
    else if (event.key === '-') zoomBy(1 / 1.6);
    else if (event.key === '0') resetView();
  };

  if (nodes.length === 0) {
    return (
      <section className="post-graph taxonomy-map" aria-labelledby="taxonomy-map-heading">
        <div className="post-graph__bar">
          <h2 id="taxonomy-map-heading" className="post-graph__title">
            {text.heading}
          </h2>
        </div>
        <p className="post-graph__empty-graph">{text.emptyMap}</p>
      </section>
    );
  }

  const fontSize = FONT_PX / (scale * transform.k);
  const labelUnit = 1 / (LABEL_PROFILES[profile].scale * tier);
  const labelItems: {
    index: number;
    node: TaxonomyNode;
    side: TaxonomyNode['labelWide']['side'];
    lift: number;
    dim: boolean;
  }[] = [];
  nodes.forEach((node, index) => {
    const placement = profile === 'wide' ? node.labelWide : node.labelNarrow;
    const forced = index === focusIndex;
    // 호버·선택으로 이웃이 아니라 흐려진 노드도 이름은 읽혀야 하므로 지우지 않고 흐리게만 한다.
    const state = labelState({
      placementZoom: placement.zoom,
      tier,
      forced,
      filteredOut: community !== null && !enabled.has(index),
      dim: focusSet !== null && !focusSet.has(index),
    });
    if (state === 'hide') return;
    labelItems.push({
      index,
      node,
      side: forced && placement.zoom === 0 ? 'b' : placement.side,
      lift: forced && placement.zoom === 0 ? 0 : placement.lift,
      dim: state === 'dim',
    });
  });

  const tipIndex = hover ?? focused;
  const tipNode = tipIndex === null ? undefined : nodes[tipIndex];
  const tipItem = labelItems.find((item) => item.index === tipIndex);
  const canvas = svgRef.current?.getBoundingClientRect();
  const tipBounds = {
    width: canvas?.width ?? width * scale,
    height: canvas?.height ?? height * scale,
  };
  const tipAnchor =
    tipNode === undefined ? { x: 0, y: 0, r: 0 } : toScreenAnchor(tipNode, transform, scale);
  const tipAvoid =
    tipNode === undefined || tipItem === undefined
      ? []
      : [
          toScreenRect(
            labelRect(tipNode, tipItem.side, tipItem.lift, profile, tier),
            transform,
            scale,
          ),
        ];
  const tipHome =
    tipNode?.kind === 'tag'
      ? categories.find((c) => c.node.community === tipNode.community)?.node.name
      : undefined;

  const selectedNode = selected === null ? undefined : nodes[selected];
  const relatedTags =
    selected === null
      ? []
      : (neighbours.get(selected) ?? []).filter((n) => nodes[n.index]?.kind === 'tag').slice(0, 8);
  const selectedHref = selectedNode === undefined ? null : hrefOf(selectedNode);

  return (
    <section
      ref={rootRef}
      className="post-graph taxonomy-map"
      aria-labelledby="taxonomy-map-heading"
    >
      <div className="post-graph__bar">
        <h2 id="taxonomy-map-heading" className="post-graph__title">
          {text.heading}
        </h2>
        <p className="post-graph__hint">{text.hint}</p>
      </div>

      <div className="post-graph__filters">
        <ul className="post-graph__legend" aria-label={text.categories}>
          {categories.map(({ node }) => (
            <li key={node.id}>
              <button
                type="button"
                className={`post-graph__chip ${colorOf(node.community)}`}
                aria-pressed={community === node.community}
                onClick={() => {
                  setCommunity((current) => (current === node.community ? null : node.community));
                  setSelected(null);
                }}
              >
                <span className="post-graph__dot" aria-hidden="true" />
                {node.name}
                <span className="post-graph__chip-count">{node.count}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>

      <div className="post-graph__canvas">
        <p id="taxonomy-map-desc" className="sr-only">
          {text.svgDesc}
        </p>
        <svg
          ref={svgRef}
          viewBox={`0 0 ${width} ${height}`}
          role="group"
          aria-label={text.svgTitle}
          aria-describedby="taxonomy-map-desc"
          data-zoom={transform.k.toFixed(2)}
          data-pan={transform.k > 1.001 ? 'true' : 'false'}
          {...pointerHandlers}
        >
          <g
            transform={`translate(${transform.x} ${transform.y}) scale(${transform.k})`}
            className="post-graph__world"
          >
            <g className="post-graph__edges">
              {edges.map((edge) => {
                const a = nodes[edge.source];
                const b = nodes[edge.target];
                if (a === undefined || b === undefined) return null;
                const strength = model.maxWeight === 0 ? 0 : edge.weight / model.maxWeight;
                const incident =
                  focusIndex !== null && (edge.source === focusIndex || edge.target === focusIndex);
                const dim =
                  (focusSet !== null && !incident) ||
                  (community !== null && !(enabled.has(edge.source) && enabled.has(edge.target)));
                return (
                  <line
                    key={`${edge.source}-${edge.target}`}
                    className={`post-graph__edge ${edge.kind === 'category-tag' ? 'is-axis' : ''} ${incident ? 'is-active' : dim ? 'is-dim' : ''}`}
                    x1={a.x}
                    y1={a.y}
                    x2={b.x}
                    y2={b.y}
                    strokeWidth={0.7 + strength * 2.3}
                    style={{ ['--pg-edge-opacity' as string]: String(0.1 + strength * 0.3) }}
                  />
                );
              })}
            </g>
            <g className="post-graph__nodes">
              {nodes.map((node, index) => {
                const classes = [
                  'post-graph__node',
                  'taxonomy-map__node',
                  node.kind === 'category' ? 'is-category' : 'is-tag',
                  colorOf(node.community),
                  index === selected ? 'is-selected' : '',
                  !enabled.has(index) ? 'is-filtered' : '',
                  focusSet !== null && !focusSet.has(index) ? 'is-dim' : '',
                ]
                  .filter(Boolean)
                  .join(' ');
                return (
                  <g
                    key={node.id}
                    ref={(element) => {
                      nodeRefs.current[index] = element;
                    }}
                    className={classes}
                    role="button"
                    tabIndex={index === tabStop ? 0 : -1}
                    aria-label={`${node.kind === 'category' ? text.kindCategory : text.kindTag} ${node.name} · ${node.count} ${text.postsCount}`}
                    aria-pressed={index === selected}
                    data-id={node.id}
                    onMouseEnter={() => setHover(index)}
                    onMouseLeave={() => setHover(null)}
                    onFocus={(event) => {
                      // 마우스 클릭으로 받은 포커스는 호버가 대신한다. 키보드 포커스만 강조·툴팁을 남긴다.
                      if (!event.currentTarget.matches(':focus-visible')) return;
                      setFocused(index);
                      ensureVisible(node.x, node.y);
                    }}
                    onBlur={() => setFocused((current) => (current === index ? null : current))}
                    onKeyDown={(event) => onNodeKeyDown(event, index)}
                    onClick={() => {
                      if (dragged.current) {
                        dragged.current = false;
                        return;
                      }
                      select(index === selected ? null : index);
                    }}
                  >
                    <circle
                      className="post-graph__hit"
                      cx={node.x}
                      cy={node.y}
                      r={Math.max(node.r + 4, 11 / (scale * transform.k))}
                    />
                    <circle className="post-graph__dot-node" cx={node.x} cy={node.y} r={node.r} />
                  </g>
                );
              })}
            </g>
            <g
              className="post-graph__labels"
              style={{ fontSize, strokeWidth: 3 / (scale * transform.k) }}
              aria-hidden="true"
            >
              {labelItems.map(({ index, node, side, lift, dim }) => {
                const rect = labelRect(node, side, lift, profile, tier);
                const pad = 3 * labelUnit;
                const centred = side === 'b' || side === 't';
                const startSide = side === 'r' || side === 'br' || side === 'tr';
                const x = centred
                  ? (rect.left + rect.right) / 2
                  : startSide
                    ? rect.left + pad
                    : rect.right - pad;
                const nearX = Math.min(rect.right, Math.max(rect.left, node.x));
                const nearY = Math.min(rect.bottom, Math.max(rect.top, node.y));
                return (
                  <g
                    key={node.id}
                    className={`${index === focusIndex ? 'is-focus' : ''} ${node.kind === 'category' ? 'is-category' : ''} ${dim ? 'is-dim' : ''}`}
                  >
                    {lift > 0 && (
                      <line
                        className="post-graph__leader"
                        x1={node.x}
                        y1={node.y}
                        x2={nearX}
                        y2={nearY}
                      />
                    )}
                    <text
                      x={x}
                      y={(rect.top + rect.bottom) / 2}
                      textAnchor={centred ? 'middle' : startSide ? 'start' : 'end'}
                      dominantBaseline="central"
                    >
                      {labelText(node.title)}
                    </text>
                  </g>
                );
              })}
            </g>
          </g>
        </svg>

        {tipNode !== undefined && (
          <GraphTooltip anchor={tipAnchor} avoid={tipAvoid} bounds={tipBounds}>
            <p className="graph-tooltip__title">{tipNode.title}</p>
            <p className="graph-tooltip__meta">
              {`${tipNode.kind === 'category' ? text.kindCategory : text.kindTag} · ${tipNode.count} ${text.postsCount}`}
              {tipHome !== undefined && ` · ${tipHome}`}
            </p>
            {tipNode.posts.slice(0, 3).map((post) => (
              <p key={post.id} className="graph-tooltip__tags">
                {post.title}
              </p>
            ))}
          </GraphTooltip>
        )}

        <div className="post-graph__zoom" role="group" aria-label={copy.zoomGroup}>
          <button type="button" onClick={() => zoomBy(1.6)} aria-label={copy.zoomIn}>
            +
          </button>
          <button type="button" onClick={() => zoomBy(1 / 1.6)} aria-label={copy.zoomOut}>
            −
          </button>
          <button type="button" onClick={resetView} aria-label={copy.zoomReset}>
            ⤢
          </button>
        </div>
      </div>
      <div className="post-graph__canvas-foot">
        <ul className="taxonomy-map__edge-legend">
          <li>
            <svg viewBox="0 0 28 6" aria-hidden="true">
              <line x1="1" y1="3" x2="27" y2="3" />
            </svg>
            {text.edgeTogether}
          </li>
          <li>
            <svg viewBox="0 0 28 6" aria-hidden="true">
              <line x1="1" y1="3" x2="27" y2="3" strokeDasharray="5 4" />
            </svg>
            {text.edgeAxis}
          </li>
        </ul>
        <p className="post-graph__canvas-hint">{text.keyboardHint}</p>
      </div>

      <p className="sr-only" aria-live="polite">
        {selectedNode?.name ?? ''}
      </p>
      <div className="post-graph__context">
        {selectedNode === undefined ? (
          <p className="post-graph__empty">{text.empty}</p>
        ) : (
          <>
            <div className="post-graph__pane">
              <p className="post-graph__label">
                {selectedNode.kind === 'category' ? text.kindCategory : text.kindTag}
              </p>
              <div className="post-graph__headline">
                <h3 className="post-graph__selected">{selectedNode.title}</h3>
                <span className="post-graph__count-chip">
                  <b>{selectedNode.count}</b> {text.postsCount}
                </span>
              </div>
              <div className="post-graph__action">
                <button
                  type="button"
                  className="post-graph__cta"
                  onClick={() =>
                    onShowPosts(
                      selectedNode.kind === 'category'
                        ? { category: selectedNode.name }
                        : { tag: selectedNode.name },
                    )
                  }
                >
                  {text.showPosts}
                </button>
                {selectedHref !== null && (
                  <a href={selectedHref} className="post-graph__open">
                    {selectedNode.kind === 'category' ? text.openCategory : text.openTag}
                  </a>
                )}
              </div>
              {relatedTags.length > 0 && (
                <div className="post-graph__block">
                  <p className="post-graph__label">{text.relatedTags}</p>
                  <ul className="post-graph__related post-graph__related--inline">
                    {relatedTags.map((neighbour) => (
                      <li key={neighbour.index}>
                        <button type="button" onClick={() => select(neighbour.index)}>
                          {nodes[neighbour.index]?.title}
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
            <div className="post-graph__pane">
              <p className="post-graph__label">{text.selectedPosts}</p>
              <ul className="post-graph__related post-graph__related--posts">
                {selectedNode.posts.slice(0, 8).map((post) => (
                  <li key={post.id}>
                    <a href={postPath(post.id, lang)}>{post.title}</a>
                    <span>{post.publishedAt}</span>
                  </li>
                ))}
                {selectedNode.count > 8 && (
                  <li className="post-graph__none">{`${text.more} ${selectedNode.count - 8} ${text.postsCount}`}</li>
                )}
              </ul>
            </div>
          </>
        )}
      </div>

      <details className="post-graph__list">
        <summary>{`${text.listSummary} (${nodes.length})`}</summary>
        {categories.map(({ node: category }) => (
          <section key={category.id}>
            <h3>{`${category.name} (${category.count})`}</h3>
            <ul>
              {nodes
                .filter((node) => node.kind === 'tag' && node.community === category.community)
                .map((tag) => {
                  const href = hrefOf(tag);
                  return (
                    <li key={tag.id}>
                      {href === null ? tag.title : <a href={href}>{tag.title}</a>}
                      <span>{` — ${tag.count} ${text.postsCount}`}</span>
                    </li>
                  );
                })}
            </ul>
          </section>
        ))}
      </details>
    </section>
  );
}
