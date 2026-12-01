import { describe, expect, it } from 'vitest';
import { buildRelatedPosts } from './related-posts';

function post(
  slug: string,
  options: {
    tags?: string[];
    category?: string;
    day?: number;
    lang?: 'ko' | 'en';
    series?: string;
  } = {},
) {
  return {
    id: slug,
    data: {
      slug,
      category: options.category ?? 'A',
      tags: options.tags ?? [],
      series: options.series,
      publishedAt: new Date(2026, 0, options.day ?? 1),
      draft: false,
      lang: options.lang ?? 'ko',
    },
  };
}

describe('NOR-266 관련 글', () => {
  it('NOR-266 AC-1: 같은 언어만, 같은 시리즈와 자기 자신은 빼고, 3개까지', () => {
    const current = post('cur', { tags: ['x'], series: 's' });
    const list = [
      current,
      post('a', { tags: ['x'] }),
      post('b', { tags: ['x'] }),
      post('c', { tags: ['x'] }),
      post('d', { tags: ['x'] }),
      post('en', { tags: ['x'], lang: 'en' }),
      post('same-series', { tags: ['x'], series: 's' }),
    ];
    const result = buildRelatedPosts(list, current).map((p) => p.data.slug);
    expect(result).toHaveLength(3);
    expect(result).not.toContain('cur');
    expect(result).not.toContain('en');
    expect(result).not.toContain('same-series');
  });

  it('NOR-266 AC-2: 태그 겹침 → 카테고리 → 최신 순', () => {
    const current = post('cur', { tags: ['x', 'y'], category: 'A' });
    const list = [
      post('recent', { day: 9 }),
      post('cat', { category: 'A', day: 1 }),
      post('one', { tags: ['x'], category: 'B', day: 2 }),
      post('two', { tags: ['x', 'y'], category: 'B', day: 3 }),
    ];
    expect(buildRelatedPosts(list, current).map((p) => p.data.slug)).toEqual([
      'two',
      'one',
      'cat',
    ]);
  });

  it('NOR-266 AC-3: 후보가 없으면 빈 배열', () => {
    const current = post('cur');
    expect(buildRelatedPosts([current], current)).toEqual([]);
  });
});
