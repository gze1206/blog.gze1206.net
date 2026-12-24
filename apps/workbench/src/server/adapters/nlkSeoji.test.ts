import { describe, expect, it, vi } from 'vitest';

import { parseCredits } from '../../core/books/nlk.js';
import { NlkSeojiProvider } from './nlkSeoji.js';

/** 테스트 전용 가짜 키. 실제 발급 값이 아니다. */
const KEY = 'TEST-KEY-do-not-leak-0123456789';
const ISBN = '9788934972464';

function jsonResponse(body: unknown, init: { ok?: boolean; status?: number } = {}): Response {
  return {
    ok: init.ok ?? true,
    status: init.status ?? 200,
    json: async () => body,
  } as unknown as Response;
}

function brokenResponse(): Response {
  return {
    ok: true,
    status: 200,
    json: async () => {
      throw new SyntaxError('Unexpected token < in JSON');
    },
  } as unknown as Response;
}

function doc(overrides: Record<string, string> = {}) {
  return {
    TITLE: '니체의 초월자',
    VOL: '',
    AUTHOR: '프리드리히 니체',
    EA_ISBN: ISBN,
    PUBLISHER: '문학동네',
    PUBLISH_PREDATE: '20210315',
    TITLE_URL: 'http://seoji.nl.go.kr/landmark/cover.jpg',
    ...overrides,
  };
}

function provider(fetchImpl: unknown, certKey: string | undefined = KEY, timeoutMs = 50) {
  return new NlkSeojiProvider({ certKey, fetch: fetchImpl as never, timeoutMs });
}

describe('NlkSeojiProvider', () => {
  it('GH-243 AC-1: 문서화된 변수로 호출하고 일치하는 문서를 옮긴다', async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse({ TOTAL_COUNT: '1', PAGE_NO: '1', docs: [doc()] }),
    );

    const result = await provider(fetchImpl).lookup(ISBN);

    expect(result).toEqual({
      status: 'found',
      metadata: {
        title: '니체의 초월자',
        authors: ['프리드리히 니체'],
        publisher: '문학동네',
        publishedYear: 2021,
        isbn13: ISBN,
        coverUrl: 'https://seoji.nl.go.kr/landmark/cover.jpg',
        source: '국립중앙도서관',
      },
    });
    const url = new URL((fetchImpl.mock.calls[0] as unknown as [string])[0]);
    expect(url.origin + url.pathname).toBe('https://www.nl.go.kr/seoji/SearchApi.do');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      cert_key: KEY,
      result_style: 'json',
      page_no: '1',
      page_size: '5',
      isbn: ISBN,
    });
  });

  /** 운영 응답(2026-12-10)에서 따온 책임표시와 읽은 결과. */
  const credits: ReadonlyArray<[string, string, string[], string[] | undefined]> = [
    [
      'GH-250 AC-1: 접두 역할',
      '지은이: 마틴 파울러 ;옮긴이: 개앞맵시,남기혁',
      ['마틴 파울러'],
      ['개앞맵시', '남기혁'],
    ],
    ['GH-250 AC-2: 접미 역할', '조슈아 블로크 지음 ;이복연 옮김', ['조슈아 블로크'], ['이복연']],
    [
      'GH-250 AC-2: 접미 역할을 쉼표로 이은 형태',
      '조슈아 블로크 지음, 이복연 옮김',
      ['조슈아 블로크'],
      ['이복연'],
    ],
    [
      'GH-250 AC-3: 역할 라벨 반복',
      '저자 : 케블린 헤니;저자 : 트리샤 지;역자 : 장현희;',
      ['케블린 헤니', '트리샤 지'],
      ['장현희'],
    ],
    ['GH-250 AC-6: 역자만 있음', '옮긴이: 김욱동', [], ['김욱동']],
    ['GH-250 AC-6: 모르는 라벨은 이름을 버리지 않는다', 'Re:Zero 지음', ['Re:Zero'], undefined],
    ['GH-250 AC-4: 역할 없음', '로버트 마틴', ['로버트 마틴'], undefined],
    ['GH-250 AC-4: 저자 라벨만 있음', '저자 : 카네히로 카즈미', ['카네히로 카즈미'], undefined],
  ];
  it('GH-250 AC-7: 긴 공백이 든 책임표시도 오래 걸리지 않는다', () => {
    const started = Date.now();
    const { authors } = parseCredits(`a${' '.repeat(100_000)}x`);
    expect(Date.now() - started).toBeLessThan(500);
    expect(authors.length).toBeGreaterThan(0);
  });

  it.each(credits)('%s', async (_name, author, authors, translators) => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse({ TOTAL_COUNT: '1', docs: [doc({ AUTHOR: author })] }),
    );

    const result = await provider(fetchImpl).lookup(ISBN);

    if (result.status !== 'found') throw new Error(`found 가 아니다: ${result.status}`);
    const metadata: Record<string, unknown> = { ...result.metadata };
    expect(metadata['authors']).toEqual(authors);
    if (translators === undefined) expect('translators' in metadata).toBe(false);
    else expect(metadata['translators']).toEqual(translators);
  });

  it('GH-243 AC-1: 접두 일치로 온 다른 책은 건너뛰고 ISBN 이 같은 문서를 고른다', async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse({
        TOTAL_COUNT: '2',
        docs: [doc({ EA_ISBN: `${ISBN.slice(0, 12)}0`, TITLE: '다른 책' }), doc()],
      }),
    );

    const result = await provider(fetchImpl).lookup(ISBN);

    expect(result).toMatchObject({ status: 'found', metadata: { title: '니체의 초월자' } });
  });

  it('GH-243 AC-2: 결과가 0건이면 없음이다', async () => {
    for (const body of [
      { TOTAL_COUNT: '0', PAGE_NO: '1', docs: [] },
      { TOTAL_COUNT: '0', PAGE_NO: '1' },
      { TOTAL_COUNT: '1', docs: [doc({ EA_ISBN: `${ISBN.slice(0, 12)}0` })] },
    ]) {
      const result = await provider(vi.fn(async () => jsonResponse(body))).lookup(ISBN);
      expect(result).toEqual({ status: 'not_found' });
    }
  });

  it.each([
    [
      '키 누락',
      { RESULT: 'ERROR', ERR_CODE: '010', ERR_MESSAGE: '인증키 정보가 없습니다.' },
      'auth',
    ],
    [
      '키 오류',
      { RESULT: 'ERROR', ERR_CODE: '011', ERR_MESSAGE: '유효하지 않은 인증키 값입니다.' },
      'auth',
    ],
    ['시스템 오류', { RESULT: 'ERROR', ERR_CODE: '000', ERR_MESSAGE: '시스템 오류' }, 'provider'],
    ['쪽당 출력 제한', { RESULT: 'ERROR', ERR_CODE: '013', ERR_MESSAGE: '제한' }, 'provider'],
  ])('GH-243 AC-3: HTTP 200 으로 온 오류(%s)는 장애다', async (_name, body, reason) => {
    const result = await provider(vi.fn(async () => jsonResponse(body))).lookup(ISBN);

    expect(result).toEqual({ status: 'failed', reason, source: '국립중앙도서관' });
  });

  it('GH-243 AC-3: 네트워크 실패는 장애다', async () => {
    const fetchImpl = vi.fn(async () => {
      throw new TypeError('fetch failed');
    });

    await expect(provider(fetchImpl).lookup(ISBN)).resolves.toMatchObject({
      status: 'failed',
      reason: 'network',
    });
  });

  it('GH-243 AC-3: 시간 초과는 장애다', async () => {
    const fetchImpl = vi.fn(
      (_url: string, init: { signal: AbortSignal }) =>
        new Promise((_resolve, reject) => {
          init.signal.addEventListener('abort', () =>
            reject(new DOMException('aborted', 'AbortError')),
          );
        }),
    );

    await expect(provider(fetchImpl, KEY, 10).lookup(ISBN)).resolves.toMatchObject({
      status: 'failed',
      reason: 'timeout',
    });
  });

  it.each([
    [500, 'http'],
    [503, 'http'],
    [404, 'http'],
    [401, 'auth'],
    [403, 'auth'],
    [429, 'quota'],
  ])('GH-243 AC-3: HTTP %i 는 장애(%s)다', async (status, reason) => {
    const result = await provider(
      vi.fn(async () => jsonResponse({}, { ok: false, status })),
    ).lookup(ISBN);

    expect(result).toMatchObject({ status: 'failed', reason });
  });

  it('GH-243 AC-3: 깨진 응답과 모르는 모양은 없음이 아니라 장애다', async () => {
    for (const response of [
      brokenResponse(),
      jsonResponse('문자열'),
      jsonResponse(null),
      jsonResponse({ hello: 'world' }),
      jsonResponse({ TOTAL_COUNT: '1', docs: 'nope' }),
    ]) {
      const result = await provider(vi.fn(async () => response)).lookup(ISBN);
      expect(result).toMatchObject({ status: 'failed', reason: 'parse' });
    }
  });

  it('GH-243 AC-4: 인증키가 없으면 호출하지 않고 미설정이다', async () => {
    for (const certKey of [undefined, '', '   ']) {
      const fetchImpl = vi.fn();
      await expect(
        new NlkSeojiProvider({ certKey, fetch: fetchImpl as never }).lookup(ISBN),
      ).resolves.toEqual({
        status: 'unconfigured',
      });
      expect(fetchImpl).not.toHaveBeenCalled();
    }
  });

  it('GH-243 AC-5: 어떤 결과에도 인증키가 남지 않는다', async () => {
    const outcomes = await Promise.all([
      provider(
        vi.fn(async () =>
          jsonResponse({ RESULT: 'ERROR', ERR_CODE: '011', ERR_MESSAGE: `bad ${KEY}` }),
        ),
      ).lookup(ISBN),
      provider(
        vi.fn(async () => {
          throw new TypeError(`fetch failed https://x/?cert_key=${KEY}`);
        }),
      ).lookup(ISBN),
      provider(vi.fn(async () => jsonResponse({}, { ok: false, status: 500 }))).lookup(ISBN),
      provider(
        vi.fn(async () =>
          jsonResponse({ TOTAL_COUNT: '1', docs: [doc({ TITLE: `제목 ${KEY}` })] }),
        ),
      ).lookup(ISBN),
    ]);

    for (const outcome of outcomes) {
      expect(JSON.stringify(outcome)).not.toContain(KEY);
    }
  });

  it('GH-243 AC-5: 요청 URL 이 든 문자열은 키를 마스킹한다', async () => {
    const { maskCertKey } = await import('../../core/books/nlk.js');
    const text = `GET https://www.nl.go.kr/seoji/SearchApi.do?cert_key=${KEY}&isbn=${ISBN} failed`;

    const masked = maskCertKey(text, KEY);

    expect(masked).not.toContain(KEY);
    expect(masked).toContain('cert_key=***');
    expect(maskCertKey(`cert_key=OTHERKEY&x=1`, KEY)).toBe('cert_key=***&x=1');
  });
});
