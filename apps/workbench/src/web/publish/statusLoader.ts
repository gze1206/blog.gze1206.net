/** 초기 효과의 재실행은 공유하고, 명시적 갱신 중 늦게 온 이전 결과는 버린다. */
export function createStatusLoader<T>(
  load: () => Promise<T>,
  onResult: (value: T) => void,
  onFinish: () => void,
) {
  let sequence = 0;
  let initial: Promise<void> | undefined;
  const refresh = async () => {
    const current = ++sequence;
    try {
      const result = await load();
      if (current === sequence) onResult(result);
    } catch {
      // 이전 상태는 유지하고 로딩만 끝낸다.
    } finally {
      if (current === sequence) onFinish();
    }
  };
  return { initial: () => (initial ??= refresh()), refresh };
}
