/**
 * 국립중앙도서관 ISBN 서지정보 OpenAPI 응답 해석 (GH-243).
 *
 * 근거: 국립중앙도서관 Open API 안내 `N31101030500` 과 가이드 v2.6 의 3절. 문서가 보장하는 것은
 * 출력 항목 이름과 오류 코드뿐이고 성공 응답의 최상위 모양은 적혀 있지 않다. 그래서 알려진 모양
 * (`TOTAL_COUNT` 와 `docs` 배열)만 받고, 어느 쪽으로도 읽히지 않으면 "없음"으로 짐작하지 않고
 * 해석 실패로 돌려준다. 오류는 HTTP 200 에 `{ RESULT: 'ERROR', ERR_CODE }` 로 온다(직접 확인).
 */
import type { BookLookupFailureReason, BookMetadata } from './metadata.js';

export const NLK_SOURCE = '국립중앙도서관';

export type NlkParse =
  | { readonly kind: 'found'; readonly metadata: BookMetadata }
  | { readonly kind: 'not_found' }
  | { readonly kind: 'failed'; readonly reason: BookLookupFailureReason };

/** 요청 변수 중 인증키 값을 가린다. 요청 URL 이 든 문자열을 기록하기 전에 거친다. */
export function maskCertKey(text: string, certKey?: string): string {
  const withoutParam = text.replace(/(cert_key=)[^&\s"']*/giu, '$1***');
  return certKey === undefined || certKey === ''
    ? withoutParam
    : withoutParam.split(certKey).join('***');
}

/** 문서에 적힌 인증 관련 코드는 010, 011 이다. 나머지는 제공처 쪽 문제로 본다. */
function reasonForErrorCode(code: string): BookLookupFailureReason {
  return code === '010' || code === '011' ? 'auth' : 'provider';
}

export function parseNlkSeoji(payload: unknown, isbn13: string): NlkParse {
  if (!isRecord(payload)) return { kind: 'failed', reason: 'parse' };

  if (payload['RESULT'] === 'ERROR') {
    const code = payload['ERR_CODE'];
    return { kind: 'failed', reason: reasonForErrorCode(typeof code === 'string' ? code : '') };
  }

  const docs = payload['docs'];
  const total = payload['TOTAL_COUNT'];
  if (docs !== undefined && !Array.isArray(docs)) return { kind: 'failed', reason: 'parse' };
  // 건수도 목록도 없으면 정상 응답인지 알 수 없다.
  if (docs === undefined && total === undefined) return { kind: 'failed', reason: 'parse' };

  const match = (docs ?? []).find(
    (entry): entry is Record<string, unknown> =>
      isRecord(entry) && text(entry['EA_ISBN']) === isbn13,
  );
  if (match === undefined) return { kind: 'not_found' };

  const title = text(match['TITLE']);
  if (title === undefined) return { kind: 'failed', reason: 'parse' };
  const volume = text(match['VOL']);
  const credits = parseCredits(text(match['AUTHOR']));

  const metadata: Record<string, unknown> = {
    title: volume === undefined ? title : `${title} ${volume}`,
    authors: credits.authors,
    translators: credits.translators.length === 0 ? undefined : credits.translators,
    publisher: text(match['PUBLISHER']),
    publishedYear: year(text(match['PUBLISH_PREDATE'])),
    isbn13,
    // 표지 주소가 http 로 올 수 있다. 저장 쪽은 https 만 받는다.
    coverUrl: text(match['TITLE_URL'])?.replace(/^http:/u, 'https:'),
    source: NLK_SOURCE,
  };
  return {
    kind: 'found',
    metadata: Object.fromEntries(
      Object.entries(metadata).filter(([, value]) => value !== undefined),
    ) as unknown as BookMetadata,
  };
}

const TRANSLATOR_ROLES = new Set(['옮긴이', '옮김', '역자', '번역', '번역자', '역']);
/** 책임표시 끝에 붙는 역할어. 긴 낱말이 먼저 맞도록 `옮긴이` 를 `옮김` 보다 앞에 둔다. */
const SUFFIX_ROLE =
  /^(.+?)\s+(지은이|지음|옮긴이|옮김|역자|번역자|번역|엮은이|엮음|그림|글|감수|역)$/u;
/** 앞에 붙는 `역할 :` 라벨. 알려진 낱말만 라벨로 본다(`Re:Zero` 같은 이름을 자르지 않으려는 것이다). */
const PREFIX_ROLE =
  /^(지은이|저자|글|그림|옮긴이|역자|번역자|번역|엮은이|엮음|감수|지음|옮김|역)\s*[:：]\s*(.+)$/u;
/** 책임표시는 짧다. 외부 응답이 비정상적으로 길어도 해석 비용이 입력 길이에 선형이 되게 자른다. */
const MAX_CREDITS_LENGTH = 500;

export interface NlkCredits {
  readonly authors: string[];
  readonly translators: string[];
}

/**
 * 책임표시(`AUTHOR`)를 저자와 역자로 나눈다. 실제 응답은 한 문자열에 역할 표기가 섞여 온다.
 *
 * - `지은이: 마틴 파울러 ;옮긴이: 개앞맵시,남기혁` (접두 라벨)
 * - `조슈아 블로크 지음 ;이복연 옮김` (접미 역할)
 * - `저자 : A;저자 : B;역자 : C;` (라벨 반복, 끝 `;`)
 * - `로버트 마틴` (역할 없음)
 *
 * 역할을 알아보지 못해도 이름은 버리지 않고 저자 쪽에 남긴다. 수기로 고칠 수 있게 하기 위해서다.
 */
export function parseCredits(value: string | undefined): NlkCredits {
  const authors: string[] = [];
  const translators: string[] = [];
  if (value === undefined) return { authors, translators };
  // 연속 공백은 하나로 줄여, 꼬리 공백을 되풀이해 훑는 정규식 비용을 없앤다.
  const input = value.slice(0, MAX_CREDITS_LENGTH).replace(/\s+/gu, ' ');

  const add = (role: string | undefined, names: readonly string[]) => {
    const target = role !== undefined && TRANSLATOR_ROLES.has(role) ? translators : authors;
    for (const name of names) if (name !== '') target.push(name);
  };

  for (const segment of input.split(';').map((entry) => entry.trim())) {
    if (segment === '') continue;
    const prefixed = PREFIX_ROLE.exec(segment);
    if (prefixed !== null) {
      add(prefixed[1], splitNames(prefixed[2] ?? ''));
      continue;
    }
    // 역할이 정해지지 않은 앞 조각은 뒤에 오는 역할어를 따른다(`A, B 지음`).
    let pending: string[] = [];
    for (const piece of segment.split(/\s*,\s*/u)) {
      const suffixed = SUFFIX_ROLE.exec(piece);
      if (suffixed === null) {
        pending.push(piece);
        continue;
      }
      add(suffixed[2], [...pending, suffixed[1] ?? '']);
      pending = [];
    }
    add(undefined, pending);
  }
  return { authors, translators };
}

function splitNames(value: string): string[] {
  return value
    .split(/\s*,\s*/u)
    .map((entry) => entry.trim())
    .filter((entry) => entry !== '');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;
}

function year(value: string | undefined): number | undefined {
  const match = value === undefined ? null : /^(\d{4})/u.exec(value);
  return match === null ? undefined : Number(match[1]);
}
