import { describe, expect, it, vi } from 'vitest';

import type { BookLookupResult, BookMetadataProvider } from '../../core/books/metadata.js';
import {
  CompositeBookMetadataProvider,
  createBookMetadataProvider,
  HttpBookMetadataProvider,
} from './bookMetadata.js';

function jsonResponse(body: unknown, ok = true): Response {
  return { ok, status: ok ? 200 : 500, json: async () => body } as unknown as Response;
}

function stub(result: BookLookupResult): BookMetadataProvider & { calls: number } {
  const value = {
    calls: 0,
    async lookup() {
      value.calls += 1;
      return result;
    },
  };
  return value;
}

const found = (source: string): BookLookupResult => ({
  status: 'found',
  metadata: { title: '책', authors: [], source },
});
const failed: BookLookupResult = { status: 'failed', reason: 'timeout', source: 'x' };

describe('HttpBookMetadataProvider (Open Library, Google Books 폴백)', () => {
  const isbn = '9788901234567';

  it('Open Library 를 먼저 보고 거기서 찾으면 Google Books 는 부르지 않는다', async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse({ [`ISBN:${isbn}`]: { title: '니체의 초월자' } }),
    );
    const provider = new HttpBookMetadataProvider({ fetch: fetchImpl as never });

    const result = await provider.lookup(isbn);

    expect(result).toMatchObject({
      status: 'found',
      metadata: { title: '니체의 초월자', source: 'Open Library' },
    });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('Open Library 가 비면 Google Books 로 넘어간다', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({}))
      .mockResolvedValueOnce(jsonResponse({ items: [{ volumeInfo: { title: '두 번째 기회' } }] }));
    const provider = new HttpBookMetadataProvider({ fetch: fetchImpl as never });

    const result = await provider.lookup(isbn);

    expect(result).toMatchObject({ status: 'found', metadata: { source: 'Google Books' } });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it('GH-243 AC-3: 둘 다 비면 없음, 하나라도 죽었으면 장애다', async () => {
    const empty = new HttpBookMetadataProvider({
      fetch: vi.fn(async () => jsonResponse({})) as never,
    });
    await expect(empty.lookup(isbn)).resolves.toEqual({ status: 'not_found' });

    const down = new HttpBookMetadataProvider({
      fetch: vi.fn(async () => {
        throw new Error('network down');
      }) as never,
    });
    await expect(down.lookup(isbn)).resolves.toMatchObject({ status: 'failed', reason: 'network' });

    const serverError = new HttpBookMetadataProvider({
      fetch: vi.fn(async () => jsonResponse({}, false)) as never,
    });
    await expect(serverError.lookup(isbn)).resolves.toMatchObject({ status: 'failed' });
  });

  it('ISBN 이 아니면 부르지도 않는다', async () => {
    const fetchImpl = vi.fn();
    const provider = new HttpBookMetadataProvider({ fetch: fetchImpl as never });

    await expect(provider.lookup('책 제목')).resolves.toEqual({ status: 'not_found' });
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe('CompositeBookMetadataProvider', () => {
  it('GH-243 AC-6: 앞 제공처가 찾으면 뒤는 부르지 않는다', async () => {
    const first = stub(found('국립중앙도서관'));
    const second = stub(found('Open Library'));

    const result = await new CompositeBookMetadataProvider([first, second]).lookup('9788901234567');

    expect(result).toMatchObject({ status: 'found', metadata: { source: '국립중앙도서관' } });
    expect(second.calls).toBe(0);
  });

  it('GH-243 AC-6: 앞이 없음·장애·미설정이면 폴백이 찾은 것을 쓴다', async () => {
    for (const first of [
      { status: 'not_found' },
      failed,
      { status: 'unconfigured' },
    ] as BookLookupResult[]) {
      const result = await new CompositeBookMetadataProvider([
        stub(first),
        stub(found('Open Library')),
      ]).lookup('9788901234567');
      expect(result).toMatchObject({ status: 'found', metadata: { source: 'Open Library' } });
    }
  });

  it('GH-243 AC-6: 못 찾았을 때 주 제공처 장애, 미설정, 없음의 우선순위는 그대로다', async () => {
    const merge = async (...results: BookLookupResult[]) =>
      new CompositeBookMetadataProvider(results.map(stub)).lookup('9788901234567');

    await expect(merge(failed, { status: 'not_found' })).resolves.toMatchObject({
      status: 'failed',
      reason: 'timeout',
    });
    await expect(merge({ status: 'unconfigured' }, { status: 'not_found' })).resolves.toEqual({
      status: 'unconfigured',
    });
    await expect(merge({ status: 'not_found' }, { status: 'not_found' })).resolves.toEqual({
      status: 'not_found',
    });
    await expect(merge(failed, { status: 'unconfigured' })).resolves.toMatchObject({
      status: 'failed',
    });
  });
});

describe('createBookMetadataProvider', () => {
  const isbn = '9788901234567';

  it('GH-243 AC-6: 운영 조합은 국립중앙도서관을 먼저 부르고 키가 없으면 폴백으로 넘어간다', async () => {
    const urls: string[] = [];
    const fetchImpl = vi.fn(async (url: string) => {
      urls.push(url);
      return jsonResponse({});
    });

    const unconfigured = await createBookMetadataProvider({
      nlkSeojiCertKey: undefined,
      fetch: fetchImpl as never,
    }).lookup(isbn);

    expect(unconfigured).toEqual({ status: 'unconfigured' });
    expect(urls.map((url) => new URL(url).hostname)).toEqual([
      'openlibrary.org',
      'www.googleapis.com',
    ]);

    urls.length = 0;
    const withKey = await createBookMetadataProvider({
      nlkSeojiCertKey: 'fake-key',
      fetch: fetchImpl as never,
    }).lookup(isbn);

    expect(new URL(urls[0] ?? '').hostname).toBe('www.nl.go.kr');
    expect(new URL(urls[0] ?? '').searchParams.get('cert_key')).toBe('fake-key');
    expect(withKey.status).toBe('failed');
  });
});

describe('CompositeBookMetadataProvider 의 폴백 한정 실패 (GH-249)', () => {
  const isbn = '9788901234567';
  const notFound: BookLookupResult = { status: 'not_found' };
  const quota: BookLookupResult = { status: 'failed', reason: 'quota', source: 'Google Books' };
  const merge = async (...results: BookLookupResult[]) =>
    new CompositeBookMetadataProvider(results.map(stub)).lookup(isbn);

  it('GH-249 AC-1: 주 제공처가 없다고 답하고 폴백 일부를 못 물었으면 없음도 장애도 아니다', async () => {
    await expect(merge(notFound, quota)).resolves.toEqual({
      status: 'not_found_partial',
      reason: 'quota',
      source: 'Google Books',
    });
    await expect(merge(notFound, notFound, quota)).resolves.toMatchObject({
      status: 'not_found_partial',
    });
  });

  it('GH-249 AC-2: 주 제공처 장애는 폴백이 가리지 못하고, 미설정은 폴백 장애가 있을 때만 장애다', async () => {
    await expect(merge(failed, notFound)).resolves.toMatchObject({ status: 'failed' });
    await expect(merge(failed, quota)).resolves.toMatchObject({
      status: 'failed',
      reason: 'timeout',
    });
    await expect(merge({ status: 'unconfigured' }, quota)).resolves.toMatchObject({
      status: 'failed',
      reason: 'quota',
    });
    await expect(merge({ status: 'unconfigured' }, notFound)).resolves.toEqual({
      status: 'unconfigured',
    });
  });

  it('GH-249 AC-3: 모두 정상 응답으로 없을 때만 없음이고, 못 물은 곳이 있으면 어떤 조합도 없음이 아니다', async () => {
    await expect(merge(notFound, notFound)).resolves.toEqual({ status: 'not_found' });

    // 미설정은 키가 필요한 주 제공처만 낼 수 있다. 폴백은 notFound, 장애만 낸다.
    const primaries: BookLookupResult[] = [notFound, { status: 'unconfigured' }, failed];
    const fallbacks: BookLookupResult[] = [notFound, failed, quota];
    for (const first of primaries) {
      for (const second of fallbacks) {
        for (const third of fallbacks) {
          const unasked = [first, second, third].some(
            (result) => result.status === 'failed' || result.status === 'unconfigured',
          );
          const result = await merge(first, second, third);
          if (unasked) expect(result.status).not.toBe('not_found');
          else expect(result.status).toBe('not_found');
        }
      }
    }
  });

  it('GH-249 AC-4: 폴백 묶음은 한쪽이 429 여도 다른 쪽이 찾으면 찾음이다', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({}, false)) // Open Library 장애
      .mockResolvedValueOnce(jsonResponse({ items: [{ volumeInfo: { title: '구글에 있음' } }] }));
    const provider = new HttpBookMetadataProvider({ fetch: fetchImpl as never });

    await expect(provider.lookup(isbn)).resolves.toMatchObject({
      status: 'found',
      metadata: { source: 'Google Books' },
    });
  });

  it('GH-249 AC-1: 운영 조합에서 국립중앙도서관이 0건이고 Google Books 가 429 면 없음이 아니다', async () => {
    const fetchImpl = vi.fn(async (url: string) => {
      const host = new URL(url).hostname;
      if (host === 'www.nl.go.kr')
        return jsonResponse({ TOTAL_COUNT: '0', PAGE_NO: '1', docs: [] });
      if (host === 'openlibrary.org') return jsonResponse({});
      return { ok: false, status: 429, json: async () => ({}) } as unknown as Response;
    });

    const result = await createBookMetadataProvider({
      nlkSeojiCertKey: 'fake-key',
      fetch: fetchImpl as never,
    }).lookup(isbn);

    expect(result).toMatchObject({ status: 'not_found_partial', reason: 'quota' });
  });
});

describe('조회 순서와 필드 병합 (GH-249)', () => {
  const isbn = '9788901234567';
  const nlkDoc = {
    TITLE: '이펙티브 자바',
    VOL: '',
    AUTHOR: '조슈아 블로크 지음, 이복연 옮김',
    EA_ISBN: isbn,
    PUBLISHER: '인사이트',
    PUBLISH_PREDATE: '20181101',
    TITLE_URL: '',
  };
  const openLibraryBody = {
    [`ISBN:${isbn}`]: {
      title: 'Effective Java',
      authors: [{ name: 'Joshua Bloch' }],
      publishers: [{ name: 'Addison-Wesley' }],
    },
  };

  function hosts(fetchImpl: ReturnType<typeof vi.fn>): string[] {
    return fetchImpl.mock.calls.map((call) => new URL(String(call[0])).hostname);
  }

  it('GH-249 AC-8: 국립중앙도서관이 찾으면 Open Library 와 Google Books 는 부르지 않는다', async () => {
    const fetchImpl = vi.fn(async (url: string) =>
      new URL(url).hostname === 'www.nl.go.kr'
        ? jsonResponse({ TOTAL_COUNT: '1', docs: [nlkDoc] })
        : jsonResponse(openLibraryBody),
    );

    const result = await createBookMetadataProvider({
      nlkSeojiCertKey: 'fake-key',
      fetch: fetchImpl as never,
    }).lookup(isbn);

    expect(result.status).toBe('found');
    expect(hosts(fetchImpl)).toEqual(['www.nl.go.kr']);
  });

  it('GH-249 AC-8: 폴백은 Open Library 다음에 Google Books 순서로 가장 뒤에 부른다', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ TOTAL_COUNT: '0', docs: [] }));

    await createBookMetadataProvider({
      nlkSeojiCertKey: 'fake-key',
      fetch: fetchImpl as never,
    }).lookup(isbn);

    expect(hosts(fetchImpl)).toEqual(['www.nl.go.kr', 'openlibrary.org', 'www.googleapis.com']);
  });

  it('GH-249 AC-9: 국립중앙도서관의 저자와 역자 분리를 뒤 제공처 응답이 덮지 않는다', async () => {
    const fetchImpl = vi.fn(async (url: string) =>
      new URL(url).hostname === 'www.nl.go.kr'
        ? jsonResponse({ TOTAL_COUNT: '1', docs: [nlkDoc] })
        : jsonResponse(openLibraryBody),
    );

    const result = await createBookMetadataProvider({
      nlkSeojiCertKey: 'fake-key',
      fetch: fetchImpl as never,
    }).lookup(isbn);

    if (result.status !== 'found') throw new Error(`found 가 아니다: ${result.status}`);
    expect(result.metadata).toMatchObject({
      authors: ['조슈아 블로크'],
      translators: ['이복연'],
      publisher: '인사이트',
    });
    expect(result.metadata.source).not.toBe('Open Library');
  });

  it('GH-249 AC-9: 앞 제공처가 비워 둔 필드를 뒤 제공처가 채우지 않는다', async () => {
    const fetchImpl = vi.fn(async (url: string) =>
      new URL(url).hostname === 'www.nl.go.kr'
        ? jsonResponse({
            TOTAL_COUNT: '1',
            docs: [{ ...nlkDoc, AUTHOR: '로버트 마틴', PUBLISHER: '' }],
          })
        : jsonResponse(openLibraryBody),
    );

    const result = await createBookMetadataProvider({
      nlkSeojiCertKey: 'fake-key',
      fetch: fetchImpl as never,
    }).lookup(isbn);

    if (result.status !== 'found') throw new Error(`found 가 아니다: ${result.status}`);
    const metadata: Record<string, unknown> = { ...result.metadata };
    expect(metadata['authors']).toEqual(['로버트 마틴']);
    expect('translators' in metadata).toBe(false);
    expect(metadata['publisher']).toBeUndefined();
    expect(hosts(fetchImpl)).toEqual(['www.nl.go.kr']);
  });
});
