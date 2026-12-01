import type { SiteEntryData } from '../api.js';

/** 발행했지만 main 에 아직 없는 변경(NOR-220 AC-4). */
export interface PendingChange {
  readonly key: string;
  readonly entry: SiteEntryData | null;
  readonly removed: string | null;
}

export function entryKey(entry: { readonly collection: string; readonly id: string }): string {
  return `${entry.collection}/${entry.id}`;
}

/** 객체 키 순서는 무시하고 값만 비교한다. 배열은 순서를 지킨다(NOR-262). */
function sameValue(left: unknown, right: unknown): boolean {
  if (left === right) return true;
  if (Array.isArray(left) || Array.isArray(right))
    return (
      Array.isArray(left) &&
      Array.isArray(right) &&
      left.length === right.length &&
      left.every((item, index) => sameValue(item, right[index]))
    );
  if (left === null || right === null || typeof left !== 'object' || typeof right !== 'object')
    return false;
  const a = left as Record<string, unknown>;
  const b = right as Record<string, unknown>;
  // 서버는 값이 undefined 인 키를 파일에 쓰지 않으므로 없는 키로 본다.
  const keys = (value: Record<string, unknown>) =>
    Object.keys(value).filter((key) => value[key] !== undefined);
  const leftKeys = keys(a);
  return leftKeys.length === keys(b).length && leftKeys.every((key) => sameValue(a[key], b[key]));
}

/**
 * main 목록에 아직 반영되지 않은 발행을 겹쳐 보인다. 반영된 것은 대기에서 뺀다.
 * 서버가 키를 스키마 순서로 다시 써서 보낸 내용과 순서가 다르므로 순서와 무관하게 비교한다(NOR-262).
 */
export function mergePending(
  main: readonly SiteEntryData[],
  pending: readonly PendingChange[],
): { entries: SiteEntryData[]; pending: PendingChange[] } {
  const byKey = new Map(main.map((entry) => [entryKey(entry), entry]));
  const waiting = pending.filter((change) => {
    const landed = change.entry
      ? sameValue(byKey.get(change.key)?.data, change.entry.data)
      : !byKey.has(change.key);
    return !(landed && (change.removed === null || !byKey.has(change.removed)));
  });
  const hidden = new Set(waiting.flatMap((change) => [change.key, change.removed ?? '']));
  const entries = main.filter((entry) => !hidden.has(entryKey(entry)));
  for (const change of waiting) if (change.entry) entries.push(change.entry);
  return { entries, pending: waiting };
}
