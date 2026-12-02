/**
 * GA4 행동 이벤트와 콘텐츠 그룹 (GH-222).
 *
 * 이벤트 이름·파라미터 표는 `docs/spec/blog/GH-222-ga4-events.md` 에 있다. 이 모듈은 DOM 을 모르는 순수
 * 함수만 담는다. 어디를 눌렀는지(링크 주소, 영역 표지)는 호출부가 읽어 넘기고, 여기서는 보낼지와
 * 무엇을 보낼지만 정한다. 개인 정보를 막는 곳도 여기다: 파라미터에는 이메일 주소나 링크 주소를 넣지 않는다.
 */
import { isGameLinkHost } from '@gze1206/content-contract/utm';
import { langFromPath } from './i18n';

export type EventParams = Record<string, string | number>;

interface AnalyticsEvent {
  readonly name: string;
  readonly params: EventParams;
}

/** 한·영 공통 값이다. 언어는 `site_language` 로 따로 보낸다. */
type ContentGroup =
  | 'home'
  | 'blog'
  | 'post'
  | 'portfolio'
  | 'about'
  | 'topics'
  | 'series'
  | 'books'
  | 'experience'
  | 'other';

const SECTION_GROUPS: Record<string, ContentGroup> = {
  portfolio: 'portfolio',
  about: 'about',
  topics: 'topics',
  category: 'topics',
  tags: 'topics',
  series: 'series',
  books: 'books',
  experience: 'experience',
};

export function contentGroupFor(pathname: string): ContentGroup {
  const segments = pathname.split('/').filter(Boolean);
  if (segments[0] === 'en') segments.shift();
  const [section, child] = segments;
  if (section === undefined) return 'home';
  if (section === 'blog') return child === undefined || /^\d+$/u.test(child) ? 'blog' : 'post';
  return SECTION_GROUPS[section] ?? 'other';
}

/** gtag `config` 에 얹을 페이지 차원. */
export function pageDimensions(pathname: string): {
  content_group: ContentGroup;
  site_language: string;
} {
  return { content_group: contentGroupFor(pathname), site_language: langFromPath(pathname) };
}

interface LinkClick {
  /** 절대 주소이거나 `origin` 기준 상대 주소. */
  readonly href: string;
  /** 지금 문서의 origin. 같은 사이트의 경력기술서 링크를 가르는 데 쓴다. */
  readonly origin: string;
  /** 링크가 놓인 영역(`about`, `header`, `portfolio_detail` …). */
  readonly location: string;
  /** 링크 종류(`play`·`store`·`demo`·`video` …). 포트폴리오 링크만 갖는다. */
  readonly kind?: string | undefined;
  /** 연락처 영역 안의 링크인가. */
  readonly contact?: boolean | undefined;
}

/** 프로젝트 id 모양. 댓글 같은 외부 입력의 링크가 임의 문자열을 실어 보내지 못하게 한다. */
const PROJECT_ID = /^[a-z0-9][a-z0-9-]{0,63}$/u;

const RESUME_PATH = '/resume.pdf';

const CONTACT_HOSTS: ReadonlyArray<readonly [host: string, type: string]> = [
  ['github.com', 'github'],
  ['solved.ac', 'solved_ac'],
  ['steamcommunity.com', 'steam'],
  ['linkedin.com', 'linkedin'],
];

function contactType(hostname: string): string {
  const host = hostname.toLowerCase().replace(/^www\./u, '');
  return CONTACT_HOSTS.find(([known]) => host === known)?.[1] ?? 'other';
}

/** 클릭한 링크가 보낼 이벤트를 정한다. 보낼 것이 없으면 `null`. */
export function classifyLinkClick({
  href,
  origin,
  location,
  kind,
  contact,
}: LinkClick): AnalyticsEvent | null {
  let url: URL;
  try {
    url = new URL(href, origin);
  } catch {
    return null;
  }

  if (url.protocol === 'mailto:') {
    return { name: 'contact_click', params: { contact_type: 'email', link_location: location } };
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;

  if (url.origin === origin && url.pathname === RESUME_PATH) {
    return { name: 'resume_download', params: { link_location: location } };
  }

  if (isGameLinkHost(url.hostname)) {
    const projectId =
      url.searchParams.get('utm_medium') === 'portfolio'
        ? url.searchParams.get('utm_campaign')
        : null;
    const defaultKind = url.hostname.toLowerCase().includes('steam') ? 'store' : 'play';
    return {
      name: 'game_link_click',
      params: {
        ...(projectId && PROJECT_ID.test(projectId) ? { project_id: projectId } : {}),
        link_kind: kind || defaultKind,
        link_location: location,
      },
    };
  }

  if (contact && url.origin !== origin) {
    return {
      name: 'contact_click',
      params: { contact_type: contactType(url.hostname), link_location: location },
    };
  }
  return null;
}

const SEARCH_TERM_MAX = 100;
const EMAIL_LIKE = /\S*@\S*/gu;

/** GA4 권장 `search` 이벤트의 파라미터. 검색어는 100자로 자르고 이메일 주소 모양은 가린다. */
export function searchEventParams(term: string, results: number): EventParams {
  const cleaned = term.trim().replace(EMAIL_LIKE, '[redacted]');
  return {
    search_term: Array.from(cleaned).slice(0, SEARCH_TERM_MAX).join(''),
    search_results: results,
  };
}
