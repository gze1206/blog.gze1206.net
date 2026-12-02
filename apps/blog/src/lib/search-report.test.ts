import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSearchReporter } from './search-report.ts';

describe('GH-222 AC-7: 검색 보고기', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('GH-222 AC-7: 입력이 멈춘 뒤 마지막 값만 한 번 보낸다', () => {
    const send = vi.fn();
    const reporter = createSearchReporter({ send, delayMs: 1500 });
    reporter.report('as', 5);
    vi.advanceTimersByTime(1000);
    reporter.report('astro', 3);
    vi.advanceTimersByTime(1499);
    expect(send).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith({ search_term: 'astro', search_results: 3 });
    vi.advanceTimersByTime(10_000);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('GH-222 AC-7: flush 하면 대기 중인 것을 곧바로 보내고 타이머를 끈다', () => {
    const send = vi.fn();
    const reporter = createSearchReporter({ send, delayMs: 1500 });
    reporter.report('astro', 3);
    reporter.flush();
    expect(send).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(10_000);
    expect(send).toHaveBeenCalledTimes(1);
    reporter.flush();
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('GH-222 AC-7: 같은 검색어는 연달아 보내지 않는다', () => {
    const send = vi.fn();
    const reporter = createSearchReporter({ send, delayMs: 1500 });
    reporter.report('astro', 3);
    vi.advanceTimersByTime(1500);
    reporter.report('astro', 3);
    vi.advanceTimersByTime(1500);
    expect(send).toHaveBeenCalledTimes(1);
    reporter.report('unity', 2);
    vi.advanceTimersByTime(1500);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('GH-222 AC-7: 보고 없이 flush 하면 아무것도 보내지 않는다', () => {
    const send = vi.fn();
    createSearchReporter({ send, delayMs: 1500 }).flush();
    expect(send).not.toHaveBeenCalled();
  });
});
