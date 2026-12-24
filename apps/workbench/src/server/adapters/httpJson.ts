import type { BookLookupFailureReason } from '../../core/books/metadata.js';

export type JsonFetch =
  | { readonly ok: true; readonly body: unknown }
  | { readonly ok: false; readonly reason: BookLookupFailureReason };

/**
 * 남의 서버에서 JSON 을 한 번 읽는다.
 *
 * 실패는 예외가 아니라 **닫힌 사유 목록**으로 돌려준다. 예외 메시지에는 요청 URL 이 들어갈 수
 * 있고, 서지 제공처는 인증키를 URL 에 싣기도 하므로 메시지를 밖으로 내보내지 않는다.
 */
export async function fetchJson(
  fetchImpl: typeof globalThis.fetch,
  url: string,
  timeoutMs: number,
): Promise<JsonFetch> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(url, { signal: controller.signal });
    if (!response.ok) return { ok: false, reason: reasonForStatus(response.status) };
    try {
      return { ok: true, body: await response.json() };
    } catch (error) {
      return { ok: false, reason: isAbort(error) ? 'timeout' : 'parse' };
    }
  } catch (error) {
    return { ok: false, reason: isAbort(error) ? 'timeout' : 'network' };
  } finally {
    clearTimeout(timer);
  }
}

function reasonForStatus(status: number): BookLookupFailureReason {
  if (status === 401 || status === 403) return 'auth';
  if (status === 429) return 'quota';
  return 'http';
}

function isAbort(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}
