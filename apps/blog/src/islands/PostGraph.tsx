import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import GraphTooltip from './GraphTooltip';
import { useGraphViewport } from './use-graph-viewport';
import type { PostGraphModel, PostGraphNode } from '../lib/post-graph/build';
import {
  buildAdjacency,
  communityTitle,
  fitTransform,
  isFilterActive,
  matchesFilter,
  nextNodeInDirection,
  toScreenAnchor,
  toScreenRect,
  type Direction,
  type GraphFilter,
} from '../lib/post-graph/graph-view';
import type { GraphCopy } from '../lib/post-graph/graph-copy';
import {
  LABEL_PROFILES,
  LABEL_ZOOMS,
  labelRect,
  labelText,
  type LabelProfile,
} from '../lib/post-graph/labels';
import { postPath } from '../lib/routes';

interface Props {
  readonly model: PostGraphModel;
  readonly copy: GraphCopy;
  /** 분류 지도에서 넘어올 때의 처음 필터(NOR-274). 있으면 그래프 보기로 시작한다. */
  readonly initialFilter?: Partial<GraphFilter> | undefined;
}

const NO_FILTER: GraphFilter = { community: null, tag: null, series: null, category: null };
const COLOR_COUNT = 8;
const FONT_PX = 11;

function colorOf(community: number): string {
  return community < 0 ? 'iso' : `c${community % COLOR_COUNT}`;
}

const KEY_DIRECTIONS: Record<string, Direction> = {
  ArrowLeft: 'left',
  ArrowRight: 'right',
  ArrowUp: 'up',
  ArrowDown: 'down',
};

interface EdgesProps {
  readonly model: PostGraphModel;
  readonly focus: ReadonlySet<number> | null;
  readonly focusIndex: number | null;
  readonly enabled: ReadonlySet<number>;
  readonly filtered: boolean;
}

/** 간선 층. 확대·이동으로는 다시 그려지지 않는다. */
const Edges = memo(function Edges({ model, focus, focusIndex, enabled, filtered }: EdgesProps) {
  return (
    <g className="post-graph__edges">
      {model.edges.map((edge) => {
        const a = model.nodes[edge.source];
        const b = model.nodes[edge.target];
        if (a === undefined || b === undefined) return null;
        const strength = model.maxWeight === 0 ? 0 : edge.weight / model.maxWeight;
        const incident =
          focusIndex !== null && (edge.source === focusIndex || edge.target === focusIndex);
        const dimmedByFocus = focus !== null && !incident;
        const dimmedByFilter = filtered && !(enabled.has(edge.source) && enabled.has(edge.target));
        const state = incident ? 'is-active' : dimmedByFocus || dimmedByFilter ? 'is-dim' : '';
        return (
          <line
            key={`${edge.source}-${edge.target}`}
            className={`post-graph__edge ${state}`}
            x1={a.x}
            y1={a.y}
            x2={b.x}
            y2={b.y}
            strokeWidth={0.7 + strength * 2.3}
            style={{ ['--pg-edge-opacity' as string]: String(0.2 + strength * 0.5) }}
          />
        );
      })}
    </g>
  );
});

export default function PostGraph({ model, copy, initialFilter }: Props) {
  const rootRef = useRef<HTMLElement>(null);
  const nodeRefs = useRef<(HTMLAnchorElement | null)[]>([]);

  const [filter, setFilter] = useState<GraphFilter>({ ...NO_FILTER, ...initialFilter });
  const [view, setView] = useState<'graph' | 'summary'>('graph');
  const [selected, setSelected] = useState<number | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  const [focused, setFocused] = useState<number | null>(null);

  const { nodes, communities, width, height, lang } = model;
  const {
    svgRef,
    dragged,
    transform,
    setTransform,
    scale,
    zoomBy,
    resetView,
    ensureVisible: ensureVisibleAt,
    pointerHandlers,
  } = useGraphViewport({ width, height, interactive: view === 'graph', rootRef });
  const adjacency = useMemo(() => buildAdjacency(model), [model]);
  const href = useCallback((node: PostGraphNode) => postPath(node.id, lang), [lang]);

  const enabled = useMemo(() => {
    const set = new Set<number>();
    nodes.forEach((node, index) => {
      if (matchesFilter(node, filter)) set.add(index);
    });
    return set;
  }, [nodes, filter]);
  const filtered = isFilterActive(filter);

  // 필터에서 빠진 글이 선택·강조로 남지 않게 한다.
  useEffect(() => {
    if (selected !== null && !enabled.has(selected)) setSelected(null);
  }, [enabled, selected]);

  // 보기를 바꾸면 사라진 노드의 호버·포커스 상태가 남지 않게 지운다.
  useEffect(() => {
    setHover(null);
    setFocused(null);
  }, [view]);

  const focusIndex = hover ?? focused ?? selected;
  const focusSet = useMemo(() => {
    if (focusIndex === null) return null;
    return new Set<number>([focusIndex, ...(adjacency.get(focusIndex) ?? []).map((n) => n.index)]);
  }, [adjacency, focusIndex]);

  const profile: LabelProfile = scale >= 0.8 ? 'wide' : 'narrow';
  const tier = [...LABEL_ZOOMS].reverse().find((z) => z <= transform.k + 1e-6) ?? 1;

  // 화면 폭이 좁으면 묶음 요약으로 시작한다. 서버 렌더는 폭을 모르므로 마운트 뒤에 정한다.
  useEffect(() => {
    if (
      initialFilter === undefined &&
      window.matchMedia('(max-width: 40rem)').matches &&
      communities.length > 1
    )
      setView('summary');
    // 처음 한 번만 정한다. 이후의 보기 전환은 독자가 한다.
  }, []);

  // --- 선택·필터 ---
  const select = (index: number | null) => {
    setSelected(index);
    if (index !== null) ensureVisible(index);
  };

  const ensureVisible = (index: number) => {
    const node = nodes[index];
    if (node !== undefined) ensureVisibleAt(node.x, node.y);
  };

  const enterCommunity = (id: number) => {
    setFilter((f) => ({ ...f, community: id }));
    setSelected(null);
    setView('graph');
    setTransform(
      fitTransform(
        nodes.filter((node) => node.community === id),
        width,
        height,
      ),
    );
  };

  const chooseCommunity = (id: number) => {
    if (filter.community === id) {
      setFilter((f) => ({ ...f, community: null }));
      setSelected(null);
    } else if (view === 'summary') {
      // 요약 보기에서는 필터가 보이지 않는다. 그 묶음의 그래프로 들어가 결과를 보여 준다.
      enterCommunity(id);
    } else {
      setFilter((f) => ({ ...f, community: id }));
      setSelected(null);
    }
  };

  const onNodeKeyDown = (event: React.KeyboardEvent<HTMLAnchorElement>, index: number) => {
    const direction = KEY_DIRECTIONS[event.key];
    if (direction !== undefined) {
      event.preventDefault();
      const target = nextNodeInDirection(nodes, index, direction, enabled);
      if (target !== index) {
        ensureVisible(target);
        nodeRefs.current[target]?.focus();
      }
    } else if (event.key === 'Escape') {
      setSelected(null);
    } else if (event.key === '+' || event.key === '=') {
      zoomBy(1.6);
    } else if (event.key === '-') {
      zoomBy(1 / 1.6);
    } else if (event.key === '0') {
      resetView();
    }
  };

  const tags = useMemo(() => {
    const counts = new Map<string, number>();
    for (const node of nodes)
      for (const tag of node.tags) counts.set(tag, (counts.get(tag) ?? 0) + 1);
    const top = [...counts.entries()]
      .filter(([, count]) => count >= 2)
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], lang))
      .slice(0, 40);
    // 분류 지도에서 넘어온 태그는 글이 1편이거나 상위 40개 밖이어도 select 에 남긴다.
    const active = filter.tag;
    if (active !== null && !top.some(([tag]) => tag === active))
      top.push([active, counts.get(active) ?? 0]);
    return top;
  }, [nodes, lang, filter.tag]);
  const seriesList = useMemo(() => {
    const map = new Map<string, string>();
    for (const node of nodes)
      if (node.series !== undefined) map.set(node.series, node.seriesName ?? node.series);
    return [...map.entries()].sort((a, b) => a[1].localeCompare(b[1], lang));
  }, [nodes, lang]);
  const isolatedCount = nodes.filter((node) => node.community === -1).length;
  const summaryLines = useMemo(() => summaryEdges(model), [model]);
  const communitySizes = useMemo(
    () => new Map(communities.map((c) => [c.id, c.size])),
    [communities],
  );
  const communityById = useMemo(() => new Map(communities.map((c) => [c.id, c])), [communities]);

  // 키보드 탭 정지점은 하나다. 노드가 수십 개여도 탭 한 번에 지나가고, 안에서는 화살표로 움직인다.
  const tabStop = useMemo(() => {
    if (selected !== null && enabled.has(selected)) return selected;
    let best = -1;
    let bestStrength = -1;
    nodes.forEach((node, index) => {
      if (enabled.has(index) && node.strength > bestStrength) {
        best = index;
        bestStrength = node.strength;
      }
    });
    return best;
  }, [selected, enabled, nodes]);

  if (nodes.length === 0) {
    return (
      <section className="post-graph" aria-labelledby="post-graph-heading">
        <div className="post-graph__bar">
          <h2 id="post-graph-heading" className="post-graph__title">
            {copy.heading}
          </h2>
        </div>
        <p className="post-graph__empty-graph">{copy.emptyGraph}</p>
      </section>
    );
  }

  const profileScale = LABEL_PROFILES[profile].scale;
  const selectedNode = selected === null ? undefined : nodes[selected];
  const fontSize = FONT_PX / (scale * transform.k);
  const labelUnit = 1 / (profileScale * tier);

  const labelItems: {
    index: number;
    node: PostGraphNode;
    side: PostGraphNode['labelWide']['side'];
    lift: number;
  }[] = [];
  nodes.forEach((node, index) => {
    const placement = profile === 'wide' ? node.labelWide : node.labelNarrow;
    const forced = index === focusIndex || index === selected;
    if (!forced && (placement.zoom === 0 || placement.zoom > tier)) return;
    if (filtered && !enabled.has(index)) return;
    if (focusSet !== null && !focusSet.has(index) && !forced) return;
    labelItems.push({
      index,
      node,
      side: forced && placement.zoom === 0 ? 'b' : placement.side,
      lift: forced && placement.zoom === 0 ? 0 : placement.lift,
    });
  });

  // 툴팁: 호버·포커스한 노드 정보. 노드 원과 그 노드의 라벨을 피해 놓는다.
  const tipIndex = hover ?? focused;
  const tipNode = tipIndex === null ? undefined : nodes[tipIndex];
  const tipItem = labelItems.find((item) => item.index === tipIndex);
  const canvasRect = svgRef.current?.getBoundingClientRect();
  const tipBounds = {
    width: canvasRect?.width ?? width * scale,
    height: canvasRect?.height ?? height * scale,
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

  // 연결 없는 글 묶음은 요약 보기의 왼쪽 아래 구석에 둔다. 다른 묶음의 이름표와 겹치지 않는다.
  const isoR = Math.max(18, 13 / scale);
  const isoX = 10 / scale + isoR;
  const isoY = height - 10 / scale - isoR;
  const communityCount = (id: number) => communitySizes.get(id) ?? 0;

  return (
    <section
      ref={rootRef}
      className="post-graph"
      aria-labelledby="post-graph-heading"
      data-view={view}
    >
      <div className="post-graph__bar">
        <h2 id="post-graph-heading" className="post-graph__title">
          {copy.heading}
        </h2>
        <p className="post-graph__hint">{copy.hint}</p>
        <div className="post-graph__view" role="group" aria-label={copy.viewLabel}>
          <button type="button" aria-pressed={view === 'graph'} onClick={() => setView('graph')}>
            {copy.viewGraph}
          </button>
          <button
            type="button"
            aria-pressed={view === 'summary'}
            onClick={() => setView('summary')}
          >
            {copy.viewSummary}
          </button>
        </div>
      </div>

      <div className="post-graph__filters">
        <ul className="post-graph__legend" aria-label={copy.communities}>
          {communities.map((community) => (
            <li key={community.id}>
              <button
                type="button"
                className={`post-graph__chip ${colorOf(community.id)}`}
                aria-pressed={filter.community === community.id}
                onClick={() => chooseCommunity(community.id)}
              >
                <span className="post-graph__dot" aria-hidden="true" />
                {communityTitle(community.label)}
                <span className="post-graph__chip-count">{community.size}</span>
              </button>
            </li>
          ))}
          {isolatedCount > 0 && (
            <li>
              <button
                type="button"
                className="post-graph__chip iso"
                aria-pressed={filter.community === -1}
                onClick={() => chooseCommunity(-1)}
              >
                <span className="post-graph__dot" aria-hidden="true" />
                {copy.isolated}
                <span className="post-graph__chip-count">{isolatedCount}</span>
              </button>
            </li>
          )}
        </ul>
        <div className="post-graph__selects">
          {tags.length > 0 && (
            <label>
              <span className="sr-only">{copy.tagFilter}</span>
              <select
                value={filter.tag ?? ''}
                onChange={(event) => setFilter((f) => ({ ...f, tag: event.target.value || null }))}
              >
                <option value="">{copy.allTags}</option>
                {tags.map(([tag, count]) => (
                  <option key={tag} value={tag}>{`${tag} (${count})`}</option>
                ))}
              </select>
            </label>
          )}
          {seriesList.length > 0 && (
            <label>
              <span className="sr-only">{copy.seriesFilter}</span>
              <select
                value={filter.series ?? ''}
                onChange={(event) =>
                  setFilter((f) => ({ ...f, series: event.target.value || null }))
                }
              >
                <option value="">{copy.allSeries}</option>
                {seriesList.map(([id, name]) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {filtered && (
            <button
              type="button"
              className="post-graph__reset"
              onClick={() => setFilter(NO_FILTER)}
            >
              {copy.resetFilters}
            </button>
          )}
        </div>
        <p className="post-graph__count" aria-live="polite">
          {filtered
            ? `${filter.category !== null ? `${filter.category} · ` : ''}${copy.filteredCount} ${enabled.size}/${nodes.length}`
            : ''}
        </p>
      </div>

      <div className="post-graph__canvas">
        <p id="post-graph-svg-desc" className="sr-only">
          {copy.svgDesc}
        </p>
        <svg
          ref={svgRef}
          viewBox={`0 0 ${width} ${height}`}
          aria-label={copy.svgTitle}
          aria-describedby="post-graph-svg-desc"
          {...pointerHandlers}
          data-zoom={transform.k.toFixed(2)}
          data-pan={view === 'graph' && transform.k > 1.001 ? 'true' : 'false'}
          role="group"
        >
          {view === 'graph' ? (
            <g
              transform={`translate(${transform.x} ${transform.y}) scale(${transform.k})`}
              className="post-graph__world"
            >
              <Edges
                model={model}
                focus={focusSet}
                focusIndex={focusIndex}
                enabled={enabled}
                filtered={filtered}
              />

              <g className="post-graph__nodes">
                {nodes.map((node, index) => {
                  const isOn = enabled.has(index);
                  const inFocus = focusSet === null || focusSet.has(index);
                  const classes = [
                    'post-graph__node',
                    colorOf(node.community),
                    index === selected ? 'is-selected' : '',
                    !isOn ? 'is-filtered' : '',
                    !inFocus ? 'is-dim' : '',
                  ]
                    .filter(Boolean)
                    .join(' ');
                  const community = communityById.get(node.community);
                  return (
                    <a
                      key={node.id}
                      ref={(element) => {
                        nodeRefs.current[index] = element;
                      }}
                      href={href(node)}
                      className={classes}
                      tabIndex={index === tabStop ? 0 : -1}
                      aria-label={`${node.title}${community === undefined ? '' : ` · ${communityTitle(community.label)}`} · ${copy.connections} ${node.degree}`}
                      aria-current={index === selected ? 'true' : undefined}
                      data-id={node.id}
                      onMouseEnter={() => setHover(index)}
                      onMouseLeave={() => setHover(null)}
                      onFocus={(event) => {
                        // 마우스 클릭으로 받은 포커스는 호버가 대신한다. 키보드 포커스만 남긴다.
                        if (!event.currentTarget.matches(':focus-visible')) return;
                        setFocused(index);
                        ensureVisible(index);
                      }}
                      onBlur={() => setFocused((current) => (current === index ? null : current))}
                      onKeyDown={(event) => onNodeKeyDown(event, index)}
                      onClick={(event) => {
                        if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0)
                          return;
                        // 끌기 직후의 click 만 막는다. 키보드 Enter(detail 0)는 그대로 통과시킨다.
                        if (dragged.current && event.detail !== 0) {
                          dragged.current = false;
                          event.preventDefault();
                          return;
                        }
                        dragged.current = false;
                        // 처음 누르면 미리보기, 이미 고른 글을 다시 누르면 글로 이동한다.
                        if (index === selected) return;
                        event.preventDefault();
                        select(index);
                      }}
                    >
                      {/* 터치로 누르기 쉽게 보이지 않는 넓은 원을 깐다. */}
                      <circle
                        className="post-graph__hit"
                        cx={node.x}
                        cy={node.y}
                        r={Math.max(node.r + 4, 11 / (scale * transform.k))}
                      />
                      <circle className="post-graph__dot-node" cx={node.x} cy={node.y} r={node.r} />
                    </a>
                  );
                })}
              </g>

              <g
                className="post-graph__labels"
                style={{ fontSize, strokeWidth: 3 / (scale * transform.k) }}
                aria-hidden="true"
              >
                {labelItems.map(({ index, node, side, lift }) => {
                  const rect = labelRect(node, side, lift, profile, tier);
                  const pad = 3 * labelUnit;
                  const centred = side === 'b' || side === 't';
                  const startSide = side === 'r' || side === 'br' || side === 'tr';
                  const x = centred
                    ? (rect.left + rect.right) / 2
                    : startSide
                      ? rect.left + pad
                      : rect.right - pad;
                  const anchor = centred ? 'middle' : startSide ? 'start' : 'end';
                  const nearX = Math.min(rect.right, Math.max(rect.left, node.x));
                  const nearY = Math.min(rect.bottom, Math.max(rect.top, node.y));
                  return (
                    <g key={node.id} className={index === focusIndex ? 'is-focus' : ''}>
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
                        textAnchor={anchor}
                        dominantBaseline="central"
                      >
                        {labelText(node.title)}
                      </text>
                    </g>
                  );
                })}
              </g>
            </g>
          ) : (
            <g className="post-graph__summary">
              {summaryLines.map((edge) => {
                const a = communities[edge.a];
                const b = communities[edge.b];
                if (a === undefined || b === undefined) return null;
                return (
                  <line
                    key={`${edge.a}-${edge.b}`}
                    className="post-graph__edge"
                    x1={a.cx}
                    y1={a.cy}
                    x2={b.cx}
                    y2={b.cy}
                    strokeWidth={1 + edge.share * 5}
                    style={{ ['--pg-edge-opacity' as string]: String(0.25 + edge.share * 0.45) }}
                  />
                );
              })}
              {communities.map((community) => {
                const radius = Math.min(78, 22 + 9 * Math.sqrt(community.size));
                const labelSize = 12 / scale;
                return (
                  <g
                    key={community.id}
                    className={`post-graph__bubble ${colorOf(community.id)}`}
                    role="button"
                    tabIndex={0}
                    aria-label={`${communityTitle(community.label)} · ${community.size} ${copy.postsUnit}`}
                    onClick={() => enterCommunity(community.id)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        enterCommunity(community.id);
                      }
                    }}
                  >
                    <circle cx={community.cx} cy={community.cy} r={radius} />
                    <text
                      x={community.cx}
                      y={community.cy}
                      textAnchor="middle"
                      dominantBaseline="central"
                      style={{ fontSize: labelSize * 1.15 }}
                      className="post-graph__bubble-count"
                    >
                      {community.size}
                    </text>
                    <text
                      x={community.cx}
                      y={community.cy + radius + labelSize * 1.3}
                      textAnchor="middle"
                      style={{ fontSize: labelSize }}
                    >
                      {labelText(communityTitle(community.label))}
                    </text>
                  </g>
                );
              })}
              {isolatedCount > 0 && (
                <g
                  className="post-graph__bubble iso"
                  role="button"
                  tabIndex={0}
                  aria-label={`${copy.isolated} · ${isolatedCount} ${copy.postsUnit}`}
                  onClick={() => enterCommunity(-1)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault();
                      enterCommunity(-1);
                    }
                  }}
                >
                  <circle cx={isoX} cy={isoY} r={isoR} />
                  <text
                    x={isoX}
                    y={isoY}
                    textAnchor="middle"
                    dominantBaseline="central"
                    className="post-graph__bubble-count"
                    style={{ fontSize: 13 / scale }}
                  >
                    {isolatedCount}
                  </text>
                  <text
                    x={isoX + isoR + 8 / scale}
                    y={isoY}
                    textAnchor="start"
                    dominantBaseline="central"
                    style={{ fontSize: 12 / scale }}
                  >
                    {copy.isolated}
                  </text>
                </g>
              )}
            </g>
          )}
        </svg>

        {view === 'graph' && tipNode !== undefined && (
          <GraphTooltip anchor={tipAnchor} avoid={tipAvoid} bounds={tipBounds}>
            <p className="graph-tooltip__title">{tipNode.title}</p>
            <p className="graph-tooltip__meta">{`${tipNode.publishedAt} · ${tipNode.category}`}</p>
            {tipNode.tags.length > 0 && (
              <p className="graph-tooltip__tags">
                {tipNode.tags.map((tag) => `#${tag}`).join(' ')}
              </p>
            )}
          </GraphTooltip>
        )}
        {view === 'graph' && (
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
        )}
        <p className="post-graph__canvas-hint">
          {view === 'summary' ? copy.summaryHint : copy.keyboardHint}
        </p>
      </div>

      <p className="sr-only" aria-live="polite">
        {selectedNode?.title ?? ''}
      </p>
      <div className="post-graph__context">
        {selectedNode === undefined || selected === null ? (
          <p className="post-graph__empty">{copy.empty}</p>
        ) : (
          <>
            <div>
              <p className="post-graph__label">{copy.selectedHeading}</p>
              <h3 className="post-graph__selected">{selectedNode.title}</h3>
              <p className="post-graph__desc">{selectedNode.description}</p>
              <p className="post-graph__signals">
                <span>{selectedNode.publishedAt}</span>
                <span>{selectedNode.category}</span>
                {selectedNode.tags.slice(0, 4).map((tag) => (
                  <span key={tag}>#{tag}</span>
                ))}
                <span>
                  <b>{selectedNode.degree}</b> {copy.connections}
                </span>
              </p>
              <p className="post-graph__action">
                <a href={href(selectedNode)}>{copy.readPost} →</a>
              </p>
            </div>
            <div>
              <p className="post-graph__label">{copy.related}</p>
              <ul className="post-graph__related">
                {(adjacency.get(selected) ?? []).map((neighbour) => {
                  const other = nodes[neighbour.index];
                  if (other === undefined) return null;
                  return (
                    <li key={other.id}>
                      <button type="button" onClick={() => select(neighbour.index)}>
                        {other.title}
                      </button>
                      <span>
                        {neighbour.kinds
                          .map((kind) => copy.kinds[kind as keyof typeof copy.kinds] ?? kind)
                          .join(' · ')}
                      </span>
                    </li>
                  );
                })}
                {(adjacency.get(selected) ?? []).length === 0 && (
                  <li className="post-graph__none">{copy.noRelated}</li>
                )}
              </ul>
            </div>
          </>
        )}
      </div>

      <details className="post-graph__list">
        <summary>{`${copy.listSummary} (${nodes.length})`}</summary>
        {[
          ...communities.map((c) => ({ id: c.id, title: communityTitle(c.label) })),
          ...(isolatedCount > 0 ? [{ id: -1, title: copy.isolated }] : []),
        ].map((group) => (
          <section key={group.id}>
            <h3>{`${group.title} (${group.id === -1 ? isolatedCount : communityCount(group.id)})`}</h3>
            <ul>
              {nodes.map(
                (node, index) =>
                  node.community === group.id && (
                    <li key={node.id}>
                      <a href={href(node)}>{node.title}</a>
                      {(adjacency.get(index) ?? []).length > 0 && (
                        <span>{` — ${copy.listRelated}: ${(adjacency.get(index) ?? [])
                          .slice(0, 3)
                          .map((n) => nodes[n.index]?.title ?? '')
                          .join(', ')}`}</span>
                      )}
                    </li>
                  ),
              )}
            </ul>
          </section>
        ))}
      </details>
    </section>
  );
}

/** 군집 사이의 간선 가중치를 합친다(요약 보기에서 군집을 잇는 선). */
function summaryEdges(model: PostGraphModel): { a: number; b: number; share: number }[] {
  const sums = new Map<string, { a: number; b: number; weight: number }>();
  for (const edge of model.edges) {
    const a = model.nodes[edge.source]?.community ?? -1;
    const b = model.nodes[edge.target]?.community ?? -1;
    if (a < 0 || b < 0 || a === b) continue;
    const [lo, hi] = a < b ? [a, b] : [b, a];
    const key = `${lo}-${hi}`;
    const entry = sums.get(key) ?? { a: lo, b: hi, weight: 0 };
    entry.weight += edge.weight;
    sums.set(key, entry);
  }
  const max = Math.max(0.0001, ...[...sums.values()].map((entry) => entry.weight));
  return [...sums.values()].map((entry) => ({ a: entry.a, b: entry.b, share: entry.weight / max }));
}
