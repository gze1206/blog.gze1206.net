/**
 * 글 상세의 댓글(Comentario) 임베드 값 (NOR-200, ADR 0019).
 *
 * 페이지 id 를 `postPath` 로 명시한다. Comentario 는 생략하면 `location.pathname` 을 쓰므로
 * `/blog/x` 와 `/blog/x/` 가 다른 댓글 목록이 된다.
 */
import { postPath } from './routes';
import type { Lang } from './i18n';

export const COMMENTS_ORIGIN = 'https://comments.gze1206.net';

/**
 * Comentario 3.19.0 `comentario.js` 의 SRI 해시. 서버나 그 앞단이 스크립트를 바꾸면 브라우저가 실행하지
 * 않는다. 서버 이미지를 갱신하면 이 값도 함께 바꾼다. `pnpm check:domains` 가 서버 본문과 대조한다.
 */
export const COMMENTS_SCRIPT_INTEGRITY =
  'sha384-LYPL1k9kCcfh4ZPBcswQmv3+cpWNdOKY2o+n/PV1uXIOgtS9ineQX7SBxONqjvhU';

export interface CommentsEmbed {
  scriptSrc: string;
  integrity: string;
  pageId: string;
  lang: Lang;
}

interface PostRef {
  readonly slug: string;
  readonly lang: Lang;
  readonly translationKey?: string | undefined;
}

/**
 * 댓글 묶음 경로(NOR-253·254). 같은 글은 언어가 달라도 한 묶음을 본다. `translationKey` 는 한국어판의
 * slug 라서(무결성 검사가 지킨다), 영어 글은 한국어판 공개 여부와 상관없이 처음부터 한국어판 경로를 쓴다.
 * 한국어 글은 자기 경로라 기존 묶음이 바뀌지 않는다. 키가 없는 영어 글은 자기 경로다.
 */
export function commentThreadPath(post: PostRef): string {
  if (post.lang !== 'ko' && post.translationKey !== undefined)
    return postPath(post.translationKey, 'ko');
  return postPath(post.slug, post.lang);
}

/** 위젯 문구는 페이지 언어를 따르고, 묶음은 `threadPath`(없으면 글 경로)다. */
export function commentsEmbed(slug: string, lang: Lang = 'ko', threadPath?: string): CommentsEmbed {
  return {
    scriptSrc: `${COMMENTS_ORIGIN}/comentario.js`,
    integrity: COMMENTS_SCRIPT_INTEGRITY,
    pageId: threadPath ?? postPath(slug, lang),
    lang,
  };
}

export function commentsTheme(isDark: boolean): 'dark' | 'light' {
  return isDark ? 'dark' : 'light';
}

/**
 * 영역이 화면에 들어오기 한참 전에 스크립트를 붙인다(NOR-276). 위젯이 준비되기까지 1~2초가 걸려서,
 * 600px 에서 시작하면 빠르게 내려오는 독자가 아직 준비되지 않은 영역에 먼저 도착한다.
 */
export const COMMENTS_ROOT_MARGIN = '1500px 0px';

/** 위젯이 이 시간 안에 준비되지 않아도 그대로 드러낸다. 위젯이 자기 오류 문구를 보인다. */
export const COMMENTS_REVEAL_TIMEOUT_MS = 12_000;

interface QueryRoot {
  querySelector(selector: string): unknown;
}

/**
 * Comentario 가 실제 댓글을 그렸는지 본다(NOR-276). 푸터가 먼저 그려지고, 이어 자체 스켈레톤
 * (`.comentario-main-area-placeholder`)이 나온 뒤 실제 목록(`ul.comentario-comments`)으로 바뀐다.
 */
export function isCommentsReady(root: QueryRoot): boolean {
  // API 가 실패하면 목록 없이 오류 상자(`role=alert`)만 그려진다. 12초를 기다리지 않고 바로 보인다.
  if (root.querySelector('.comentario-message-box.comentario-error') !== null) return true;
  return (
    root.querySelector('ul.comentario-comments') !== null &&
    root.querySelector('.comentario-main-area-placeholder') === null
  );
}
