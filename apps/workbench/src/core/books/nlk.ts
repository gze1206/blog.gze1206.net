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
  const author = text(match['AUTHOR']);

  const metadata: Record<string, unknown> = {
    title: volume === undefined ? title : `${title} ${volume}`,
    authors: author === undefined ? [] : splitAuthors(author),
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

/** `지은이 ; 옮긴이` 같은 책임표시는 흔히 `;` 나 `,` 로 이어진다. 역할 표기는 이름과 함께 둔다. */
function splitAuthors(value: string): string[] {
  return value
    .split(/\s*[;,]\s*/u)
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
