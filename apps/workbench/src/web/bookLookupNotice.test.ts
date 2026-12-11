import { describe, expect, it } from 'vitest';

import { bookLookupNotice } from './bookLookupNotice.js';

describe('bookLookupNotice', () => {
  it('GH-243 AC-8: 찾음, 없음, 미설정, 장애는 서로 다른 문구와 어조다', () => {
    const notices = [
      bookLookupNotice({
        status: 'found',
        found: true,
        metadata: { title: '책', authors: [], source: '국립중앙도서관' },
      }),
      bookLookupNotice({ status: 'not_found', found: false, metadata: null }),
      bookLookupNotice({ status: 'unconfigured', found: false, metadata: null }),
      bookLookupNotice({ status: 'failed', reason: 'timeout', found: false, metadata: null }),
    ];

    expect(new Set(notices.map((notice) => notice.text)).size).toBe(4);
    expect(notices[0]).toMatchObject({ tone: 'info' });
    expect(notices[0]?.text).toContain('국립중앙도서관');
    expect(notices[1]?.text).toContain('없습니다');
    expect(notices[2]?.text).toContain('설정');
    expect(notices[3]?.text).toContain('응답하지');
    expect(notices[3]).toMatchObject({ tone: 'warning' });
  });

  it('GH-243 AC-8: 없음 외의 문구는 모두 직접 입력을 안내하고, 장애 사유별로 다르다', () => {
    const reasons = ['network', 'timeout', 'http', 'auth', 'quota', 'parse', 'provider'] as const;
    const texts = reasons.map(
      (reason) => bookLookupNotice({ status: 'failed', reason, found: false, metadata: null }).text,
    );

    expect(new Set(texts).size).toBe(reasons.length);
    for (const text of texts) expect(text).toContain('직접');
    expect(bookLookupNotice({ status: 'not_found', found: false, metadata: null }).text).toContain(
      '직접',
    );
    expect(
      bookLookupNotice({ status: 'unconfigured', found: false, metadata: null }).text,
    ).toContain('직접');
  });

  it('GH-249 AC-6: 폴백 일부를 못 물은 없음은 없음, 장애와 다른 경고 문구로 직접 입력을 안내한다', () => {
    const partial = bookLookupNotice({
      status: 'not_found_partial',
      reason: 'quota',
      found: false,
      metadata: null,
    });
    const missing = bookLookupNotice({ status: 'not_found', found: false, metadata: null });
    const failure = bookLookupNotice({
      status: 'failed',
      reason: 'quota',
      found: false,
      metadata: null,
    });

    expect(partial.tone).toBe('warning');
    expect(partial.text).toContain('국립중앙도서관');
    expect(partial.text).toContain('직접');
    expect(partial.text).not.toBe(missing.text);
    expect(partial.text).not.toBe(failure.text);
    expect(partial.text).not.toContain('이 ISBN 이 없습니다');
  });
});
