import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PostGraphModel, PostGraphNode } from '../lib/post-graph/build';
import {
  buildAdjacency,
  clampTransform,
  communityTitle,
  fitTransform,
  isFilterActive,
  matchesFilter,
  nextNodeInDirection,
  zoomAt,
  type Direction,
  type GraphFilter,
  type ViewTransform,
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
}

const NO_FILTER: GraphFilter = { community: null, tag: null, series: null };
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

export default function PostGraph({ model, copy }: Props) {
  const rootRef = useRef<HTMLElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const nodeRefs = useRef<(HTMLAnchorElement | null)[]>([]);
  const dragged = useRef(false);

  const [filter, setFilter] = useState<GraphFilter>(NO_FILTER);
  const [view, setView] = useState<'graph' | 'summary'>('graph');
  const [selected, setSelected] = useState<number | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  const [focused, setFocused] = useState<number | null>(null);
  const [transform, setTransform] = useState<ViewTransform>({ k: 1, x: 0, y: 0 });
  const [scale, setScale] = useState(0.9);

  const { nodes, communities, width, height, lang } = model;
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
    if (window.matchMedia('(max-width: 40rem)').matches && communities.length > 1)
      setView('summary');
  }, [communities.length]);

  // 배율 측정 + 첫 그리기 표식(성능 측정용).
  useEffect(() => {
    const svg = svgRef.current;
    if (svg === null) return;
    const measure = () => setScale(svg.getBoundingClientRect().width / width || 0.9);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(svg);
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        performance.mark('post-graph:ready');
        rootRef.current?.setAttribute('data-ready', 'true');
      }),
    );
    return () => observer.disconnect();
  }, [width]);

  const toViewBox = useCallback(
    (clientX: number, clientY: number) => {
      const rect = svgRef.current?.getBoundingClientRect();
      if (rect === undefined || rect.width === 0) return { x: 0, y: 0 };
      return {
        x: ((clientX - rect.left) / rect.width) * width,
        y: ((clientY - rect.top) / rect.height) * height,
      };
    },
    [width, height],
  );

  // --- 확대·이동: 포인터 하나는 이동, 둘은 핀치 ---
  const pointers = useRef(
    new Map<number, { x: number; y: number; startX: number; startY: number }>(),
  );
  const gesture = useRef<{ distance: number; k: number } | null>(null);

  const onPointerDown = (event: React.PointerEvent<SVGSVGElement>) => {
    if (view !== 'graph') return;
    pointers.current.set(event.pointerId, {
      x: event.clientX,
      y: event.clientY,
      startX: event.clientX,
      startY: event.clientY,
    });
    dragged.current = false;
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      if (a !== undefined && b !== undefined)
        gesture.current = { distance: Math.hypot(a.x - b.x, a.y - b.y), k: transform.k };
    }
  };

  const onPointerMove = (event: React.PointerEvent<SVGSVGElement>) => {
    const previous = pointers.current.get(event.pointerId);
    if (previous === undefined) return;
    // 버튼을 이미 뗀 마우스가 돌아온 경우: 남은 항목을 지우고 이동을 멈춘다.
    if (event.pointerType === 'mouse' && event.buttons === 0) {
      pointers.current.delete(event.pointerId);
      return;
    }
    const current = { ...previous, x: event.clientX, y: event.clientY };
    pointers.current.set(event.pointerId, current);

    if (pointers.current.size === 2 && gesture.current !== null) {
      const [a, b] = [...pointers.current.values()];
      if (a === undefined || b === undefined) return;
      const distance = Math.hypot(a.x - b.x, a.y - b.y);
      const center = toViewBox((a.x + b.x) / 2, (a.y + b.y) / 2);
      dragged.current = true;
      const start = gesture.current;
      setTransform((t) =>
        zoomAt(t, (start.k * (distance / start.distance)) / t.k, center.x, center.y, width, height),
      );
      return;
    }
    if (pointers.current.size !== 1) return;
    const rect = svgRef.current?.getBoundingClientRect();
    if (rect === undefined || rect.width === 0) return;
    const dx = current.x - previous.x;
    const dy = current.y - previous.y;
    // 임계값은 시작점부터의 누적 거리로 잰다. 천천히 끌어도 이동이 시작된다.
    if (
      !dragged.current &&
      Math.hypot(current.x - previous.startX, current.y - previous.startY) < 4
    )
      return;
    if (transform.k <= 1.001) return;
    if (!dragged.current) {
      // 끌기가 시작된 뒤에만 캡처한다. 처음부터 캡처하면 노드로 가야 할 click 이 svg 로 간다.
      try {
        event.currentTarget.setPointerCapture(event.pointerId);
      } catch {
        // 이미 끝난 포인터면 캡처 없이 계속한다.
      }
    }
    dragged.current = true;
    const ratio = width / rect.width;
    setTransform((t) =>
      clampTransform({ ...t, x: t.x + dx * ratio, y: t.y + dy * ratio }, width, height),
    );
  };

  const onPointerUp = (event: React.PointerEvent<SVGSVGElement>) => {
    pointers.current.delete(event.pointerId);
    if (pointers.current.size < 2) gesture.current = null;
  };

  // 휠 확대는 ctrl·⌘(트랙패드 핀치 포함)일 때만 잡는다. 그냥 휠은 페이지 스크롤에 남긴다.
  useEffect(() => {
    const svg = svgRef.current;
    if (svg === null) return;
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      const point = toViewBox(event.clientX, event.clientY);
      setTransform((t) =>
        zoomAt(t, Math.exp(-event.deltaY * 0.0025), point.x, point.y, width, height),
      );
    };
    svg.addEventListener('wheel', onWheel, { passive: false });
    return () => svg.removeEventListener('wheel', onWheel);
  }, [toViewBox, width, height]);

  const zoomBy = (factor: number) =>
    setTransform((t) => zoomAt(t, factor, width / 2, height / 2, width, height));
  const resetView = () => setTransform({ k: 1, x: 0, y: 0 });

  // --- 선택·필터 ---
  const select = (index: number | null) => {
    setSelected(index);
    if (index !== null) ensureVisible(index);
  };

  const ensureVisible = (index: number) => {
    const node = nodes[index];
    if (node === undefined) return;
    setTransform((t) => {
      const sx = t.x + node.x * t.k;
      const sy = t.y + node.y * t.k;
      const margin = 40;
      if (sx > margin && sx < width - margin && sy > margin && sy < height - margin) return t;
      return clampTransform(
        { ...t, x: width / 2 - node.x * t.k, y: height / 2 - node.y * t.k },
        width,
        height,
      );
    });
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
    return [...counts.entries()]
      .filter(([, count]) => count >= 2)
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], lang))
      .slice(0, 40);
  }, [nodes, lang]);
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
          {filtered ? `${copy.filteredCount} ${enabled.size}/${nodes.length}` : ''}
        </p>
      </div>

      <div className="post-graph__canvas">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${width} ${height}`}
          aria-labelledby="post-graph-svg-title post-graph-svg-desc"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          data-zoom={transform.k.toFixed(2)}
          data-pan={view === 'graph' && transform.k > 1.001 ? 'true' : 'false'}
          role="group"
        >
          <title id="post-graph-svg-title">{copy.svgTitle}</title>
          <desc id="post-graph-svg-desc">{copy.svgDesc}</desc>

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
                      onFocus={() => {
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
