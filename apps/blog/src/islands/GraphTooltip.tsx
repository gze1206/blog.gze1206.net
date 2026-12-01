/**
 * 그래프 노드용 자체 툴팁 (NOR-274). 브라우저 기본 툴팁(`<title>`)은 라벨을 가리고 꾸밀 수
 * 없어 쓰지 않는다. 위치는 노드 원과 그 노드의 라벨을 피해 캔버스 안에서 정한다.
 */
import { useLayoutEffect, useRef, useState } from 'react';
import { placeTooltip } from '../lib/post-graph/graph-view';

interface Rect {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

interface Props {
  /** 캔버스(화면 px) 기준 노드 중심·반지름. */
  readonly anchor: { readonly x: number; readonly y: number; readonly r: number };
  readonly avoid: readonly Rect[];
  readonly bounds: { readonly width: number; readonly height: number };
  readonly children: React.ReactNode;
}

export default function GraphTooltip({ anchor, avoid, bounds, children }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [spot, setSpot] = useState<{ left: number; top: number } | null>(null);

  // 내용이 바뀌면 크기도 바뀌므로 렌더마다 다시 잰다. 같은 자리면 상태를 바꾸지 않아 반복되지 않는다.
  useLayoutEffect(() => {
    const element = ref.current;
    if (element === null) return;
    const next = placeTooltip(
      { width: element.offsetWidth, height: element.offsetHeight },
      anchor,
      avoid,
      bounds,
    );
    setSpot((previous) =>
      previous !== null && previous.left === next.left && previous.top === next.top
        ? previous
        : next,
    );
  });

  return (
    <div
      ref={ref}
      className="graph-tooltip"
      aria-hidden="true"
      style={{
        left: spot?.left ?? 0,
        top: spot?.top ?? 0,
        visibility: spot === null ? 'hidden' : 'visible',
      }}
    >
      {children}
    </div>
  );
}
