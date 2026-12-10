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

  it('GH-243 AC-6: 못 찾았을 때 합침 우선순위는 장애, 미설정, 없음이다', async () => {
    const merge = async (...results: BookLookupResult[]) =>
      new CompositeBookMetadataProvider(results.map(stub)).lookup('9788901234567');

    await expect(merge(failed, { status: 'not_found' })).resolves.toMatchObject({
      status: 'failed',
      reason: 'timeout',
    });
    await expect(merge({ status: 'not_found' }, failed)).resolves.toMatchObject({
      status: 'failed',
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
