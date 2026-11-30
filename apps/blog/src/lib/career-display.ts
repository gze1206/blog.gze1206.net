import { portfolioSummary } from './portfolio-summary';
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
  const text = portfolioSummary(entry.summary)
    .map((part) => part.text)
    .join('')
    .trim();
  const end = /[.!?。](?=\s|$)/u.exec(text);
  return end === null ? text : text.slice(0, end.index + 1);
}

/** 요약에는 핵심 기술만 담는다. 목록의 앞쪽이 중요한 기술이다. */
export function cardStack(stack: readonly string[]): string[] {
  return stack.slice(0, 4);
}

export interface FigurePart {
  readonly text: string;
  readonly strong?: true;
}

const FIGURE =
  /(?:수[천백만]|\d[\d,.]*)\s?(?:%|ms|MB|GB|KB|fps|px|x|배|명|인|판|개월|개|건|회|종|곳|년|월|시간|분|초|줄|만|천|억|people|players|games|bots|rounds|months|years|hours|minutes|seconds|times)?/gu;

/** 결과 문장에서 숫자와 단위를 찾아 강조할 조각으로 나눈다(NOR-259 AC-6). */
export function highlightFigures(text: string): FigurePart[] {
  const parts: FigurePart[] = [];
  let last = 0;
  for (const match of text.matchAll(FIGURE)) {
    const token = match[0].trimEnd();
    if (!/[\d수]/u.test(token)) continue;
    // 단위 없는 "수천" 같은 어림값은 뒤의 단어가 없으면 강조하지 않는다.
    if (/^수[천백만]$/u.test(token)) continue;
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

/** 링크 종류를 화면 문구로 바꾼다. 키 이름(`repo`)을 그대로 내보내면 방문자에게는 은어다. */
export function linkLabels(lang: Lang): Record<string, string> {
  return lang === 'en'
    ? { repo: 'Repository', demo: 'Demo', video: 'Video', article: 'Article' }
    : { repo: '저장소', demo: '데모', video: '영상', article: '관련 글' };
}
