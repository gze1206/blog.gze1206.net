import { expect, it } from 'vitest';
import { sortPortfolio } from './portfolio';

it('NOR-197 AC-10: 같은 날짜나 기간 누락은 ID 순서로 정렬한다', () => {
  expect(sortPortfolio([{ id: 'b' }, { id: 'a' }]).map((entry) => entry.id)).toEqual(['a', 'b']);
});

it('NOR-255 AC-1: 시작월 최신순으로 정렬하고 기간 누락은 뒤로 보낸다', () => {
  expect(
    sortPortfolio([
      { id: 'missing', data: { priority: 0 } },
      { id: 'old', data: { period: '2022.01 – 2023.08' } },
      { id: 'new', data: { period: '2026.11 – 2026.11' } },
      { id: 'middle', data: { period: '2026.04 – 2026.12', priority: 0 } },
      { id: 'same', data: { period: '2026.11 – ' } },
    ]).map((entry) => entry.id),
  ).toEqual(['new', 'same', 'middle', 'old', 'missing']);
});
