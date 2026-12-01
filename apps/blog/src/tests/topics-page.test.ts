import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const readSource = (relativePath: string) =>
  readFileSync(join(process.cwd(), relativePath), 'utf8');

describe('/topics 탐색 계약 (NOR-152, NOR-269)', () => {
  const pageSource = readSource('src/pages/topics.astro');
  const graphSource = readSource('src/islands/PostGraph.tsx');

  it('그래프 없이도 갈 수 있도록 정적 목록을 그래프 앞뒤에 둔다', () => {
    const categories = pageSource.indexOf('<TaxonomyCategoryList');
    const graph = pageSource.indexOf('<ExploreGraph');
    const tags = pageSource.indexOf('<TaxonomyTagList');

    expect(categories).toBeGreaterThan(-1);
    expect(categories).toBeLessThan(graph);
    expect(graph).toBeLessThan(tags);
  });

  it('관계 계산과 배치는 빌드 타임에 끝나고, 클라이언트는 난수를 쓰지 않는다', () => {
    expect(pageSource).toContain('getExploreGraphs(lang)');
    expect(graphSource).not.toContain('Math.random');
  });

  it('노드는 실제 링크이고, 새 탭으로 여는 조작은 브라우저에 맡긴다', () => {
    expect(graphSource).toContain('href={href(node)}');
    expect(graphSource).toContain('event.metaKey || event.ctrlKey || event.shiftKey');
  });

  it('영어 경로는 같은 페이지를 그리며 언어를 경로에서 읽는다', () => {
    expect(readSource('src/pages/en/topics.astro')).toContain("from '../topics.astro'");
    expect(pageSource).toContain('langFromPath(Astro.url.pathname)');
  });

  it('그래프 밖에서도 같은 글을 고를 수 있도록 글 목록(details)을 함께 낸다', () => {
    expect(graphSource).toContain('post-graph__list');
  });
});
