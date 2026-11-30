import { expect, it } from 'vitest';
import { sortExperiences, sortProjects } from './site-order.ts';

it('orders current experiences first, then end and start date, filtering private entries', () => {
  const make = (id: string, period: string, endDate: Date | null, visible = true) => ({
    id,
    data: { period, endDate, visible },
  });
  expect(
    sortExperiences([
      make('old-start', '2020.01 – 2025.01', new Date('2025-01-01')),
      make('new-start', '2022.01 – 2025.01', new Date('2025-01-01')),
      make('private', '2023.01 – 현재', null, false),
      make('current', '2024.01 – 현재', null),
    ]).map(({ id }) => id),
  ).toEqual(['current', 'new-start', 'old-start']);
});

it('orders projects by priority then most recent period and stable ID', () => {
  const projects = [
    { id: 'z', data: { priority: 1, period: '2020.01 – 2022.01' } },
    { id: 'b', data: { priority: 1, period: '2023.01 – 2024.01' } },
    { id: 'a', data: { priority: 0, period: '2010.01 – 2011.01' } },
  ];
  expect(sortProjects(projects).map(({ id }) => id)).toEqual(['a', 'b', 'z']);
});
