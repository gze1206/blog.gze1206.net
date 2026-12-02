/**
 * 외부 게임 링크의 UTM (GH-218). 블로그가 itch.io·Steam 쪽 GA4 에서 유입 경로로 보이게 한다.
 *
 * 원고의 주소는 깨끗하게 두고, 화면과 PDF 를 만드는 단계에서 이 함수를 지난 값만 쓴다. 대상은 호스트
 * 허용 목록으로 가르므로 GitHub 같은 다른 외부 링크는 그대로 나간다.
 */

export const UTM_SOURCE = 'gze1206.net';

export const UTM_MEDIUMS = ['portfolio', 'resume_pdf', 'post'] as const;
export type UtmMedium = (typeof UTM_MEDIUMS)[number];

export interface GameLinkUtm {
  /** 링크가 놓인 위치. */
  readonly medium: UtmMedium;
  /** 포트폴리오·PDF 는 프로젝트 id, 글 본문은 글 slug. */
  readonly campaign: string;
  /** 영문 화면만 `utm_content=en` 이 붙는다. 한국어는 기본값이라 비운다. */
  readonly lang?: 'ko' | 'en' | undefined;
}

const GAME_HOSTS = new Set(['itch.io', 'store.steampowered.com']);

/** `itch.io`, `*.itch.io`, `store.steampowered.com`. 접미사만 닮은 호스트(`evil-itch.io`)는 아니다. */
export function isGameLinkHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/u, '');
  return GAME_HOSTS.has(host) || host.endsWith('.itch.io');
}

function hasUtmParam(query: string): boolean {
  return query.split('&').some((pair) => {
    const name = pair.split('=', 1)[0] ?? '';
    let decoded = name;
    try {
      decoded = decodeURIComponent(name);
    } catch {
      // 퍼센트 인코딩이 깨졌으면 원문 이름으로 판단한다.
    }
    return decoded.toLowerCase().startsWith('utm_');
  });
}

/**
 * 대상 링크에 UTM 을 붙인 주소를 돌려준다. 대상이 아니거나 해석할 수 없으면 입력 그대로다.
 *
 * 이미 `utm_*` 파라미터가 있으면 덮어쓰거나 보태지 않는다(사람이 단 값 존중, 재적용 시 같은 결과).
 * URL 을 다시 직렬화하지 않고 원문 뒤에 이어 붙이므로 기존 쿼리와 해시의 표기가 바뀌지 않는다.
 */
export function withGameLinkUtm(url: string, utm: GameLinkUtm): string {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return url;
  }
  if (!['http:', 'https:'].includes(parsed.protocol) || !isGameLinkHost(parsed.hostname))
    return url;

  const hashAt = url.indexOf('#');
  const head = hashAt < 0 ? url : url.slice(0, hashAt);
  const hash = hashAt < 0 ? '' : url.slice(hashAt);
  const queryAt = head.indexOf('?');
  if (queryAt >= 0 && hasUtmParam(head.slice(queryAt + 1))) return url;

  const params = [
    ['utm_source', UTM_SOURCE],
    ['utm_medium', utm.medium],
    ['utm_campaign', utm.campaign],
    ...(utm.lang === 'en' ? [['utm_content', 'en']] : []),
  ]
    .map(([key, value]) => `${key}=${encodeURIComponent(value ?? '')}`)
    .join('&');
  const separator = queryAt < 0 ? '?' : /[?&]$/u.test(head) ? '' : '&';
  return `${head}${separator}${params}${hash}`;
}
