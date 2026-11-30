import { expect, it } from 'vitest';
import { sortPortfolio } from './portfolio';

it('NOR-197 AC-10: 포트폴리오를 안정적인 ID 순서로 정렬한다', () => {
  expect(sortPortfolio([{ id: 'b' }, { id: 'a' }]).map((entry) => entry.id)).toEqual(['a', 'b']);
});

it('중요도가 높은 프로젝트를 앞에 놓는다', () => {
  expect(
    sortPortfolio([
      { id: 'a', data: { priority: 2 } },
      { id: 'z', data: { priority: 0 } },
    ]).map((entry) => entry.id),
  ).toEqual(['z', 'a']);
});
