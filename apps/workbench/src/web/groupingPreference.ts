export type Grouping = 'category' | 'series';
const GROUPING_KEY = 'workbench.documentGrouping';

export function readGrouping(): Grouping {
  try {
    return localStorage.getItem(GROUPING_KEY) === 'series' ? 'series' : 'category';
  } catch {
    return 'category';
  }
}

export function saveGrouping(value: Grouping): void {
  try {
    localStorage.setItem(GROUPING_KEY, value);
  } catch {
    // 저장할 수 없어도 현재 화면에서는 선택을 유지한다.
  }
}
