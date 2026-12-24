/** identity 확인 CLI의 동의 창 제한 시간. 값은 시험이 단언한다. */
export const IDENTITY_OAUTH_TIMEOUTS = {
  timeoutMs: 600_000,
  exchangeTimeoutMs: 120_000,
} as const;

/** 동의 창을 연 직후 stderr로 내는 한 줄 안내. URL·인증 코드·subject는 담지 않는다. */
export function identityConsentNotice(timeoutMs: number): string {
  return `동의 창을 열었습니다. 제한 시간 ${Math.round(timeoutMs / 60_000)}분 안에 완료하세요.\n`;
}
