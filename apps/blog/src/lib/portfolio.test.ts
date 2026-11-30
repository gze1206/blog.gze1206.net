import { expect, it } from 'vitest';
import { sortPortfolio } from './portfolio';

it('NOR-197 AC-10: 같은 날짜나 기간 누락은 ID 순서로 정렬한다', () => {
  expect(sortPortfolio([{ id: 'b' }, { id: 'a' }]).map((entry) => entry.id)).toEqual(['a', 'b']);
});

it('NOR-259 AC-4: priority 가 작은 항목을 먼저 두고 같으면 시작월 최신순, 기간 누락은 뒤로 보낸다', () => {
  expect(
    sortPortfolio([
      { id: 'missing', data: {} },
      { id: 'old', data: { period: '2022.01 – 2023.08' } },
      { id: 'new', data: { period: '2026.11 – 2026.11' } },
      { id: 'middle', data: { period: '2026.04 – 2026.12', priority: 0 } },
      { id: 'same', data: { period: '2026.11 – 현재' } },
    ]).map((entry) => entry.id),
  ).toEqual(['middle', 'new', 'same', 'old', 'missing']);
});

it('NOR-255 AC-1: 잘못된 전체 기간은 시작월과 무관하게 뒤에 놓는다', () => {
  const entries = [
    { id: 'reversed', data: { period: '2030.12 – 2020.01' } },
    { id: 'invalid-end', data: { period: '2030.12 – nonsense' } },
    { id: 'bad-month', data: { period: '2030.13 – 현재' } },
    { id: 'valid', data: { period: '2020.01 – 현재' } },
    { id: 'missing' },
  ];
  expect(sortPortfolio(entries).map((entry) => entry.id)).toEqual([
    'valid',
    'bad-month',
    'invalid-end',
    'missing',
    'reversed',
  ]);
});

it('NOR-257 AC-4: 공개 포트폴리오만 정렬해 목록과 상세 경로에 전달한다', async () => {
  const { portfolioForDisplay } = await import('./portfolio');
  const entries = [
    { id: 'legacy', data: { period: '2020.01 – 현재' } },
    { id: 'neither', data: { showInPortfolio: false, showInResume: false } },
    { id: 'resume', data: { showInPortfolio: false, showInResume: true } },
    { id: 'portfolio', data: { showInPortfolio: true, showInResume: false } },
    { id: 'both', data: { showInPortfolio: true, showInResume: true } },
  ];
  expect(portfolioForDisplay(entries).map(({ id }) => id)).toEqual(['legacy', 'both', 'portfolio']);
});
