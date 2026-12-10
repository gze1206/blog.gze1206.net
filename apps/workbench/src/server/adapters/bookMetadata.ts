import {
  normalizeIsbn,
  parseGoogleBooks,
  parseOpenLibrary,
  type BookLookupResult,
  type BookMetadata,
  type BookMetadataProvider,
} from '../../core/books/metadata.js';
import { fetchJson } from './httpJson.js';
import { NlkSeojiProvider } from './nlkSeoji.js';

/**
 * 서지정보 제공처 (NOR-189, GH-243).
 *
 * 1순위는 국립중앙도서관(`NlkSeojiProvider`)이다. Open Library 와 Google Books 는 키가 필요 없는
 * 폴백으로 남긴다 — 외서와 국립중앙도서관에 아직 없는 책을 보완하고, 실패해도 사유로 구분되어
 * 잃는 것이 없다. 조회는 **등록하는 순간 한 번**이며 화면을 그릴 때마다 남의 서버를 부르지 않는다.
 */
export interface HttpBookMetadataProviderOptions {
  /** 테스트가 갈아끼운다. 기본은 런타임의 `fetch`. */
  readonly fetch?: typeof globalThis.fetch;
  /** 남의 서버가 느릴 때 등록 화면이 함께 멈추지 않도록 자른다. */
  readonly timeoutMs?: number;
}

/** 키 없이 쓰는 폴백: Open Library 를 먼저 보고, 비면 Google Books 를 본다. */
export class HttpBookMetadataProvider implements BookMetadataProvider {
  private readonly fetchImpl: typeof globalThis.fetch;
  private readonly timeoutMs: number;

  public constructor(options: HttpBookMetadataProviderOptions = {}) {
    this.fetchImpl = options.fetch ?? globalThis.fetch;
    this.timeoutMs = options.timeoutMs ?? 5000;
  }

  public async lookup(isbn: string): Promise<BookLookupResult> {
    const isbn13 = normalizeIsbn(isbn);
    if (isbn13 === null) return { status: 'not_found' };

    const openLibrary = await this.read(
      `https://openlibrary.org/api/books?bibkeys=ISBN:${isbn13}&format=json&jscmd=data`,
      (body) => parseOpenLibrary(body, isbn13),
      'Open Library',
    );
    if (openLibrary.status === 'found') return openLibrary;

    const google = await this.read(
      `https://www.googleapis.com/books/v1/volumes?q=isbn:${isbn13}`,
      (body) => parseGoogleBooks(body, isbn13),
      'Google Books',
    );
    if (google.status === 'found') return google;

    // 둘 다 못 찾았을 때: 한쪽이라도 못 물어봤다면 "없다"고 말할 수 없다.
    return merge([openLibrary, google]);
  }

  private async read(
    url: string,
    parse: (body: unknown) => BookMetadata | null,
    source: string,
  ): Promise<BookLookupResult> {
    const response = await fetchJson(this.fetchImpl, url, this.timeoutMs);
    if (!response.ok) return { status: 'failed', reason: response.reason, source };
    const metadata = parse(response.body);
    return metadata === null ? { status: 'not_found' } : { status: 'found', metadata };
  }
}

/** 앞에서부터 보고, 찾으면 거기서 멈춘다. 못 찾았을 때만 [`merge`](#merge) 규칙으로 합친다. */
export class CompositeBookMetadataProvider implements BookMetadataProvider {
  public constructor(private readonly providers: readonly BookMetadataProvider[]) {}

  public async lookup(isbn: string): Promise<BookLookupResult> {
    const results: BookLookupResult[] = [];
    for (const provider of this.providers) {
      const result = await provider.lookup(isbn);
      if (result.status === 'found') return result;
      results.push(result);
    }
    return merge(results);
  }
}

/** 못 찾은 결과들의 합침: 장애 > 미설정 > 없음. 장애가 하나라도 있으면 "없다"고 단정하지 않는다. */
function merge(results: readonly BookLookupResult[]): BookLookupResult {
  const failure = results.find(
    (result): result is Extract<BookLookupResult, { status: 'failed' }> =>
      result.status === 'failed',
  );
  if (failure !== undefined) return failure;
  if (results.some((result) => result.status === 'unconfigured')) return { status: 'unconfigured' };
  return { status: 'not_found' };
}

/** 운영 조합: 국립중앙도서관 → Open Library → Google Books. */
export function createBookMetadataProvider(options: {
  readonly nlkSeojiCertKey: string | undefined;
  /** 테스트가 갈아끼운다. */
  readonly fetch?: typeof globalThis.fetch;
}): BookMetadataProvider {
  const http = options.fetch === undefined ? {} : { fetch: options.fetch };
  return new CompositeBookMetadataProvider([
    new NlkSeojiProvider({ certKey: options.nlkSeojiCertKey, ...http }),
    new HttpBookMetadataProvider(http),
  ]);
}
