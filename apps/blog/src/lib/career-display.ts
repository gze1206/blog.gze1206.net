import type { Lang } from './i18n';

/**
 * 같은 달에 시작하고 끝난 기간은 한 번만 쓴다(NOR-259 AC-3). "2026.11 – 2026.11" 은
 * 읽는 쪽에서 오타로 보인다. 영어판은 "현재"만 바꾼다.
 */
export function formatPeriod(period: string, lang: Lang): string {
  const [from, to] = period.split(' – ');
  if (from !== undefined && from === to) return from;
  return lang === 'en' ? period.replace('현재', 'Present') : period;
}

/** 요약 화면의 한 줄. 직접 쓴 `tagline` 이 없으면 소개의 첫 문장으로 대신한다(NOR-259 AC-5). */
export function cardTagline(entry: {
  readonly tagline?: string | undefined;
  readonly summary: string;
}): string {
  if (entry.tagline) return entry.tagline;
  // 소개의 링크 표기를 지우지 않고 첫 문장만 자른다. 링크 주소의 점은 뒤에 공백이 없어 문장 끝으로 오인하지 않는다.
  const text = entry.summary.trim();
  const end = /[.!?。](?=\s|$)/u.exec(text);
  return end === null ? text : text.slice(0, end.index + 1);
}

/** 요약에는 핵심 기술만 담는다. 목록의 앞쪽이 중요한 기술이다. */
export function cardStack(stack: readonly string[]): string[] {
  return stack.slice(0, 4);
}

interface FigurePart {
  readonly text: string;
  readonly strong?: true;
}

const KO_UNIT = '(?:%|배|명|인|판|개월|개|건|회|종|곳|년|월|시간|분(?!기)|초|줄|원)';
const EN_UNIT =
  '(?:ms|MB|GB|KB|fps|px|x|people|person|players?|games?|bots?|rounds?|months?|years?|hours?|minutes?|seconds?|times)(?![A-Za-z])';
// 식별자 속 숫자(x86)와 문장 부호(2024.)는 잡지 않고, 단위가 붙은 숫자만 강조한다.
const FIGURE = new RegExp(
  `(?<![A-Za-z0-9])(?:수[천백만]|\\d+(?:[.,]\\d+)*)(?:\\s?${EN_UNIT}|\\s?(?:[만천억]\\s?)?${KO_UNIT}|[만천억])`,
  'gu',
);

/** 결과 문장에서 숫자와 단위를 찾아 강조할 조각으로 나눈다(NOR-259 AC-6). */
export function highlightFigures(text: string): FigurePart[] {
  const parts: FigurePart[] = [];
  let last = 0;
  for (const match of text.matchAll(FIGURE)) {
    const token = match[0];
    if (match.index > last) parts.push({ text: text.slice(last, match.index) });
    parts.push({ text: token, strong: true });
    last = match.index + token.length;
  }
  if (last < text.length || parts.length === 0) parts.push({ text: text.slice(last) });
  return parts;
}

/** 정렬된 목록에서 이전·다음 항목(NOR-259 AC-7). */
export function neighbors<T extends { readonly id: string }>(
  list: readonly T[],
  id: string,
): { prev: T | undefined; next: T | undefined } {
  const index = list.findIndex((entry) => entry.id === id);
  if (index < 0) return { prev: undefined, next: undefined };
  return { prev: list[index - 1], next: list[index + 1] };
}

const LINK_KINDS = ['repo', 'demo', 'video', 'article'] as const;

/** 링크 종류를 화면 문구로 바꾼다. 키 이름(`repo`)을 그대로 내보내면 방문자에게는 은어다. */
function linkLabels(lang: Lang): Record<(typeof LINK_KINDS)[number], string> {
  return lang === 'en'
    ? { repo: 'Repository', demo: 'Demo', video: 'Video', article: 'Article' }
    : { repo: '저장소', demo: '데모', video: '영상', article: '관련 글' };
}

/** 상세 메타 패널·경력 카드의 팀 라벨. 값은 팀 이름이므로 '형태' 가 아니라 '팀' 이다(NOR-277). */
export function teamLabel(lang: Lang): string {
  return lang === 'en' ? 'Team' : '팀';
}

interface PortfolioLinkItem {
  readonly kind: (typeof LINK_KINDS)[number];
  readonly url: string;
  readonly label: string;
}

/**
 * 포트폴리오 링크를 화면에 그릴 목록으로 편다(NOR-277). 표시명은 지정(`label`·`labelEn`)이 있으면
 * 그것, 없으면 종류별 기본이다. 영어 화면은 한국어 `label` 로 되돌아가지 않는다.
 */
export function portfolioLinks(
  links: readonly {
    readonly repo?: string | undefined;
    readonly demo?: string | undefined;
    readonly video?: string | undefined;
    readonly article?: string | undefined;
    readonly label?: string | undefined;
    readonly labelEn?: string | undefined;
  }[],
  lang: Lang,
): PortfolioLinkItem[] {
  const defaults = linkLabels(lang);
  return links.flatMap((link) => {
    const custom = lang === 'en' ? link.labelEn : link.label;
    return LINK_KINDS.flatMap((kind) => {
      const url = link[kind];
      return url === undefined ? [] : [{ kind, url, label: custom ?? defaults[kind] }];
    });
  });
}
