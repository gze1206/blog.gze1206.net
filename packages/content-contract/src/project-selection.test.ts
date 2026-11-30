import { expect, it } from 'vitest';
import { portfolioSchema } from './index.ts';
import * as contract from './index.ts';

it('NOR-257 AC-1: 누락된 수록 설정은 참이고 명시 값은 보존하며 다른 타입은 거부한다', () => {
  const base = { title: '작업', summary: '소개', stack: ['C#'] };
  const legacy = portfolioSchema.parse(base) as unknown as Record<string, unknown>;
  expect(legacy['showInPortfolio']).toBe(true);
  expect(legacy['showInResume']).toBe(true);
  const explicit = portfolioSchema.parse({
    ...base,
    showInPortfolio: false,
    showInResume: true,
  }) as unknown as Record<string, unknown>;
  expect(explicit['showInPortfolio']).toBe(false);
  expect(explicit['showInResume']).toBe(true);
  for (const field of ['showInPortfolio', 'showInResume']) {
    for (const invalid of ['false', null, 0]) {
      expect(portfolioSchema.safeParse({ ...base, [field]: invalid }).success).toBe(false);
    }
  }
});

it('NOR-257 AC-2: 두 대상은 네 조합과 구형 항목을 독립적으로 선별하고 순서와 원본을 보존한다', () => {
  const entries = [
    { id: 'both', data: { showInPortfolio: true, showInResume: true } },
    { id: 'portfolio', data: { showInPortfolio: true, showInResume: false } },
    { id: 'resume', data: { showInPortfolio: false, showInResume: true } },
    { id: 'neither', data: { showInPortfolio: false, showInResume: false } },
    { id: 'legacy', data: {} },
    { id: 'partial', data: { showInPortfolio: false } },
  ];
  const snapshot = structuredClone(entries);
  const select = (
    contract as unknown as {
      selectProjects: (entries: typeof entries, target: 'portfolio' | 'resume') => typeof entries;
    }
  ).selectProjects;
  const portfolio = select(entries, 'portfolio');
  const resume = select(entries, 'resume');
  expect(portfolio.map(({ id }) => id)).toEqual(['both', 'portfolio', 'legacy']);
  expect(resume.map(({ id }) => id)).toEqual(['both', 'resume', 'legacy', 'partial']);
  expect(portfolio[0]).toBe(entries[0]);
  expect(entries).toEqual(snapshot);
  expect(portfolio).not.toBe(entries);
});
