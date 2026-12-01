/**
 * 탐색 그래프 (NOR-274). 기본은 카테고리·태그 관계 지도이고, 글 관계 그래프는 두 번째 보기다.
 * 지도에서 노드를 고르면 "글 관계로 보기" 로 그 분류로 필터한 글 관계 그래프로 넘어간다.
 * 두 캔버스의 의미(노드·간선)는 섞지 않고 이동만 이어 준다.
 */
import { useRef, useState } from 'react';
import type { PostGraphModel } from '../lib/post-graph/build';
import type { GraphCopy } from '../lib/post-graph/graph-copy';
import type { GraphFilter } from '../lib/post-graph/graph-view';
import type { TaxonomyMapModel } from '../lib/post-graph/taxonomy-map';
import PostGraph from './PostGraph';
import TaxonomyMap from './TaxonomyMap';

interface Props {
  readonly map: TaxonomyMapModel;
  readonly model: PostGraphModel;
  readonly copy: GraphCopy;
}

export default function ExploreGraph({ map, model, copy }: Props) {
  const [view, setView] = useState<'map' | 'posts'>('map');
  const tabsRef = useRef<HTMLDivElement>(null);
  const [filter, setFilter] = useState<Partial<GraphFilter> | undefined>(undefined);

  const show = (next: 'map' | 'posts', nextFilter?: Partial<GraphFilter>) => {
    setFilter(nextFilter);
    setView(next);
    // 누른 단추(예: 지도의 "글 관계로 보기")가 사라지므로 포커스를 현재 탭으로 옮긴다.
    requestAnimationFrame(() =>
      tabsRef.current?.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus(),
    );
  };

  return (
    <div className="explore-graph" data-view={view}>
      <div ref={tabsRef} className="explore-graph__tabs" role="group" aria-label={copy.tabs.label}>
        <button type="button" aria-pressed={view === 'map'} onClick={() => show('map')}>
          {copy.tabs.map}
        </button>
        <button type="button" aria-pressed={view === 'posts'} onClick={() => show('posts')}>
          {copy.tabs.posts}
        </button>
      </div>
      {view === 'map' ? (
        <TaxonomyMap model={map} copy={copy} onShowPosts={(next) => show('posts', next)} />
      ) : (
        <PostGraph
          key={JSON.stringify(filter ?? null)}
          model={model}
          copy={copy}
          initialFilter={filter}
        />
      )}
    </div>
  );
}
