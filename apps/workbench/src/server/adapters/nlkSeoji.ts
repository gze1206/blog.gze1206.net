import { maskCertKey, NLK_SOURCE, parseNlkSeoji } from '../../core/books/nlk.js';
import {
  normalizeIsbn,
  type BookLookupResult,
  type BookMetadataProvider,
} from '../../core/books/metadata.js';
import { fetchJson } from './httpJson.js';

/**
 * 국립중앙도서관 ISBN 서지정보 제공처 (GH-243).
 *
 * 인증키는 생성자로만 받고(서버 설정이 환경 변수에서 읽는다), 요청 URL 에만 쓴다. 결과에는
 * 닫힌 사유만 싣고 URL 이나 제공처 메시지는 싣지 않는다. 키가 없으면 호출하지 않고
 * `unconfigured` 다 — 장애와 설정 누락은 사용자가 할 일이 다르다.
 */
const ENDPOINT = 'https://www.nl.go.kr/seoji/SearchApi.do';
/** ISBN 검색은 우절단(접두 일치)이라 같은 ISBN 이 아닌 문서가 섞일 수 있다. 여유를 둔다. */
const PAGE_SIZE = 5;

export interface NlkSeojiProviderOptions {
  /** 발급받은 인증키. 비어 있으면 미설정이다. */
  readonly certKey: string | undefined;
  readonly fetch?: typeof globalThis.fetch;
  readonly timeoutMs?: number;
}

export class NlkSeojiProvider implements BookMetadataProvider {
  private readonly certKey: string | undefined;
  private readonly fetchImpl: typeof globalThis.fetch;
  private readonly timeoutMs: number;

  public constructor(options: NlkSeojiProviderOptions) {
    const key = options.certKey?.trim();
    this.certKey = key === undefined || key === '' ? undefined : key;
    this.fetchImpl = options.fetch ?? globalThis.fetch;
    this.timeoutMs = options.timeoutMs ?? 5000;
  }

  public async lookup(isbn: string): Promise<BookLookupResult> {
    const isbn13 = normalizeIsbn(isbn);
    if (isbn13 === null) return { status: 'not_found' };
    if (this.certKey === undefined) return { status: 'unconfigured' };

    const query = new URLSearchParams({
      cert_key: this.certKey,
      result_style: 'json',
      page_no: '1',
      page_size: String(PAGE_SIZE),
      isbn: isbn13,
    });
    const response = await fetchJson(
      this.fetchImpl,
      `${ENDPOINT}?${query.toString()}`,
      this.timeoutMs,
    );
    if (!response.ok) return { status: 'failed', reason: response.reason, source: NLK_SOURCE };

    const parsed = parseNlkSeoji(response.body, isbn13);
    switch (parsed.kind) {
      case 'found':
        return { status: 'found', metadata: this.scrub(parsed.metadata) };
      case 'not_found':
        return { status: 'not_found' };
      case 'failed':
        return { status: 'failed', reason: parsed.reason, source: NLK_SOURCE };
    }
  }

  /** 제공처가 받은 키를 되돌려 주는 일은 없어야 하지만, 결과에 남는 일이 없게 마지막으로 거른다. */
  private scrub<T>(value: T): T {
    const json = JSON.stringify(value);
    // 키에 따옴표나 역슬래시가 있으면 JSON 안에서는 이스케이프된 모양이라 둘 다 가린다.
    const escaped =
      this.certKey === undefined ? undefined : JSON.stringify(this.certKey).slice(1, -1);
    return JSON.parse(maskCertKey(maskCertKey(json, this.certKey), escaped)) as T;
  }
}
