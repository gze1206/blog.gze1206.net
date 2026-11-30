import { expect, it, vi } from 'vitest';

import { createStatusLoader } from './statusLoader.js';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((ok, fail) => {
    resolve = ok;
    reject = fail;
  });
  return { promise, resolve, reject };
}

it('NOR-228 AC-10: 초기 효과가 반복되어도 한 요청을 공유한다', async () => {
  const pending = deferred<string>();
  const fetch = vi.fn(() => pending.promise);
  const results: string[] = [];
  const loader = createStatusLoader(
    fetch,
    (value) => results.push(value),
    () => undefined,
  );
  const a = loader.initial();
  const b = loader.initial();
  expect(fetch).toHaveBeenCalledTimes(1);
  pending.resolve('published');
  await Promise.all([a, b]);
  expect(results).toEqual(['published']);
});

it('NOR-228 AC-10: 이전 응답과 실패는 최신 갱신을 덮지 않는다', async () => {
  const first = deferred<string>();
  const second = deferred<string>();
  const fetch = vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
  const results: string[] = [];
  const finished = vi.fn();
  const loader = createStatusLoader<string>(fetch, (value) => results.push(value), finished);
  const a = loader.initial();
  const b = loader.refresh();
  second.resolve('differs');
  await b;
  first.resolve('published');
  await a;
  expect(results).toEqual(['differs']);
  expect(finished).toHaveBeenCalledTimes(1);
});

it('NOR-228 AC-9: 실패한 최신 조회는 로딩을 끝낸다', async () => {
  const pending = deferred<string>();
  const finished = vi.fn();
  const loader = createStatusLoader(
    () => pending.promise,
    () => undefined,
    finished,
  );
  const result = loader.initial();
  pending.reject(new Error('offline'));
  await result;
  expect(finished).toHaveBeenCalledTimes(1);
});
