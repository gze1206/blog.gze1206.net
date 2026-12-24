import { describe, expect, it } from 'vitest';
import { IDENTITY_OAUTH_TIMEOUTS, identityConsentNotice } from './calendarIdentityConfig.js';

describe('identity 동의 창 제한 시간', () => {
  it('동의 대기는 10분, 코드 교환은 2분으로 명시한다', () => {
    expect(IDENTITY_OAUTH_TIMEOUTS).toEqual({ timeoutMs: 600_000, exchangeTimeoutMs: 120_000 });
  });

  it('안내 문구는 제한 시간만 알리고 URL·코드·subject를 담지 않는다', () => {
    const notice = identityConsentNotice(IDENTITY_OAUTH_TIMEOUTS.timeoutMs);
    expect(notice).toContain('10분');
    expect(notice.trim().split('\n')).toHaveLength(1);
    expect(notice).not.toMatch(/https?:|code|subject/iu);
  });
});
