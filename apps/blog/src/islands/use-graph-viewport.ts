/**
 * 그래프 캔버스의 확대·이동 (NOR-269, NOR-274). 분류 지도와 글 관계 그래프가 함께 쓴다.
 * 포인터 하나는 이동, 둘은 핀치, ctrl·⌘ 휠은 확대다. 그냥 휠은 페이지 스크롤에 남긴다.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { clampTransform, zoomAt, type ViewTransform } from '../lib/post-graph/graph-view';

interface Options {
  readonly width: number;
  readonly height: number;
  /** 이동·핀치를 받을지(요약 보기에서는 끈다). */
  readonly interactive: boolean;
  readonly rootRef: React.RefObject<HTMLElement | null>;
}

export function useGraphViewport({ width, height, interactive, rootRef }: Options) {
  const svgRef = useRef<SVGSVGElement>(null);
  const dragged = useRef(false);
  const [transform, setTransform] = useState<ViewTransform>({ k: 1, x: 0, y: 0 });
  const [scale, setScale] = useState(0.9);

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
  }, [width, rootRef]);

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

  const pointers = useRef(
    new Map<number, { x: number; y: number; startX: number; startY: number }>(),
  );
  const gesture = useRef<{ distance: number; k: number } | null>(null);

  const onPointerDown = (event: React.PointerEvent<SVGSVGElement>) => {
    if (!interactive) return;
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

  /** 점(뷰박스 좌표)이 화면 밖이면 가운데로 옮긴다. */
  const ensureVisible = (x: number, y: number) => {
    setTransform((t) => {
      const sx = t.x + x * t.k;
      const sy = t.y + y * t.k;
      const margin = 40;
      if (sx > margin && sx < width - margin && sy > margin && sy < height - margin) return t;
      return clampTransform(
        { ...t, x: width / 2 - x * t.k, y: height / 2 - y * t.k },
        width,
        height,
      );
    });
  };

  return {
    svgRef,
    dragged,
    transform,
    setTransform,
    scale,
    zoomBy,
    resetView,
    ensureVisible,
    pointerHandlers: {
      onPointerDown,
      onPointerMove,
      onPointerUp,
      onPointerCancel: onPointerUp,
    },
  };
}
