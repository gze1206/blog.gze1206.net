/**
 * 검색 이벤트를 모아 한 번만 보낸다 (GH-222).
 *
 * 검색창은 입력마다 결과가 바뀐다. 그때마다 `search` 를 보내면 "as", "ast", "astr" 이 모두 쌓이므로,
 * 입력이 `delayMs` 동안 멈췄을 때 마지막 값만 보낸다. 결과를 열거나 팔레트를 닫을 때는 `flush` 로
 * 기다리지 않고 보낸다. 같은 검색어를 연달아 보내지는 않는다.
 */
import { searchEventParams, type EventParams } from './analytics-events';

export interface SearchReporterOptions {
  readonly send: (params: EventParams) => void;
  readonly delayMs: number;
}

export interface SearchReporter {
  report(term: string, results: number): void;
  flush(): void;
}

export function createSearchReporter({ send, delayMs }: SearchReporterOptions): SearchReporter {
  let pending: EventParams | null = null;
  let lastSent: string | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const flush = (): void => {
    clearTimeout(timer);
    timer = undefined;
    if (pending === null) return;
    const params = pending;
    pending = null;
    if (params['search_term'] === lastSent) return;
    lastSent = String(params['search_term']);
    send(params);
  };

  return {
    report(term, results) {
      pending = searchEventParams(term, results);
      clearTimeout(timer);
      timer = setTimeout(flush, delayMs);
    },
    flush,
  };
}
