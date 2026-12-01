/**
 * 글 끝에 붙는 관련 글 선정 (NOR-266).
 *
 * 막다른 길을 없애는 것이 목적이라 단순한 규칙만 쓴다: 같은 언어 글 중, 같은 태그가 많은 순,
 * 같은 카테고리, 최신 순. 같은 시리즈 글은 시리즈 내비게이션이 맡으므로 뺀다.
 */
import type { PostLike } from './posts';

const RELATED_POST_LIMIT = 3;

export function buildRelatedPosts<T extends PostLike>(
  posts: readonly T[],
  current: T,
  limit: number = RELATED_POST_LIMIT,
): T[] {
  const lang = current.data.lang ?? 'ko';
  const tags = new Set(current.data.tags);
  const series = current.data.series;
  return posts
    .filter(
      (post) =>
        post.data.slug !== current.data.slug &&
        (post.data.lang ?? 'ko') === lang &&
        !(series !== undefined && post.data.series === series),
    )
    .map((post) => ({
      post,
      shared: post.data.tags.filter((tag) => tags.has(tag)).length,
      sameCategory: post.data.category === current.data.category ? 1 : 0,
    }))
    .sort(
      (a, b) =>
        b.shared - a.shared ||
        b.sameCategory - a.sameCategory ||
        b.post.data.publishedAt.getTime() - a.post.data.publishedAt.getTime(),
    )
    .slice(0, limit)
    .map(({ post }) => post);
}
