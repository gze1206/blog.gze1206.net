import { expect, it } from 'vitest';
import type { DocumentSummary, SiteEntryData } from './api.js';
import { sortDocuments, sortSiteEntries } from './listOrder.js';

it('NOR-221 AC-4: 발행 글의 재편집은 순서를 바꾸지 않고 한영 동률은 언어로 고정한다', () => {
  const base = {
    kind: 'public-draft',
    label: '',
    title: '같은 제목',
    publishedAt: '2025-01-01',
    createdAt: '2024-01-01',
  };
  const en = { ...base, id: 'en', lang: 'en', updatedAt: '2026-01-01' };
  const ko = { ...base, id: 'ko', lang: 'ko', updatedAt: '2027-01-01' };
  const state = { en: 'published' as const, ko: 'differs' as const };
  expect(sortDocuments([ko, en], state).map((doc) => doc.lang)).toEqual(['en', 'ko']);
  expect(
    sortDocuments([{ ...en, updatedAt: '2030-01-01' }, ko], state).map((doc) => doc.lang),
  ).toEqual(['en', 'ko']);
});

it('NOR-221 AC-4: 카테고리 목록에서는 시리즈 순번보다 날짜를 따른다', () => {
  const docs: DocumentSummary[] = [
    {
      id: '1',
      title: '첫 편',
      label: '',
      kind: 'public-draft',
      updatedAt: '2025-01-01',
      publishedAt: '2025-01-01',
    },
    {
      id: '2',
      title: '둘째 편',
      label: '',
      kind: 'public-draft',
      updatedAt: '2026-01-01',
      publishedAt: '2026-01-01',
    },
  ];
  expect(
    sortDocuments(docs, { '1': 'published', '2': 'published' }).map((doc) => doc.title),
  ).toEqual(['둘째 편', '첫 편']);
});

it('NOR-208 AC-10: 경력 동률은 시작월로, 포트폴리오 잘못된 기간은 뒤에, 시리즈는 제목으로 정렬한다', () => {
  const entry = (
    collection: SiteEntryData['collection'],
    data: Record<string, unknown>,
    id: string,
  ): SiteEntryData => ({ collection, data, id });
  const jobs = [
    entry(
      'experience',
      {
        organization: '먼저 시작',
        period: '2020.01 – 2024.01',
        endDate: '2024-01-01',
        visible: false,
      },
      'a',
    ),
    entry(
      'experience',
      {
        organization: '나중 시작',
        period: '2022.01 – 2024.01',
        endDate: '2024-01-01',
        visible: true,
      },
      'z',
    ),
  ];
  expect(sortSiteEntries(jobs).map((item) => item.data.organization)).toEqual([
    '나중 시작',
    '먼저 시작',
  ]);
  const invalidDate = entry(
    'experience',
    { organization: '잘못된 날짜', period: '2030.01 – 2030.02', endDate: '2030-02-30' },
    'x',
  );
  expect(
    sortSiteEntries([invalidDate, ...jobs.slice(0, 1)]).map((item) => item.data.organization),
  ).toEqual(['먼저 시작', '잘못된 날짜']);
  const projects = [
    entry('portfolio', { title: '잘못됨', period: '2030.01 – 2020.01' }, 'a'),
    entry('portfolio', { title: '올바름', period: '2024.01 – 현재' }, 'z'),
  ];
  expect(sortSiteEntries(projects).map((item) => item.data.title)).toEqual(['올바름', '잘못됨']);
  const series = [entry('series', { name: 'Zulu' }, 'a'), entry('series', { name: 'Alpha' }, 'z')];
  expect(sortSiteEntries(series).map((item) => item.data.name)).toEqual(['Alpha', 'Zulu']);
  expect(sortSiteEntries([...series].reverse()).map((item) => item.data.name)).toEqual([
    'Alpha',
    'Zulu',
  ]);
  const tied = [
    entry('series', { name: '같음', description: 'B' }, 'a'),
    entry('series', { description: 'A', name: '같음' }, 'z'),
  ];
  expect(sortSiteEntries(tied).map((item) => item.data.description)).toEqual(['A', 'B']);
  expect(sortSiteEntries([...tied].reverse()).map((item) => item.data.description)).toEqual([
    'A',
    'B',
  ]);
});

it('NOR-221 AC-4: 모든 표시 기준이 같은 문서는 입력 순서와 관계없이 고유 키로 동률을 푼다', () => {
  const base = {
    title: '같은 제목',
    lang: 'ko',
    label: '',
    kind: 'public-draft',
    createdAt: '2025-01-01',
    updatedAt: '2026-01-01',
    publishedAt: '2025-01-01',
  };
  const a = { ...base, id: 'a' };
  const b = { ...base, id: 'b' };
  const statuses = { a: 'published' as const, b: 'published' as const };
  expect(sortDocuments([b, a], statuses).map((item) => item.id)).toEqual(['a', 'b']);
  expect(sortDocuments([a, b], statuses).map((item) => item.id)).toEqual(['a', 'b']);
});

it('NOR-208 AC-10: 표시 데이터가 같은 사이트 항목은 고유 키로 동률을 푼다', () => {
  const a: SiteEntryData = { collection: 'series', id: 'a', data: { name: '같음' } };
  const b: SiteEntryData = { collection: 'series', id: 'b', data: { name: '같음' } };
  expect(sortSiteEntries([b, a]).map((item) => item.id)).toEqual(['a', 'b']);
  expect(sortSiteEntries([a, b]).map((item) => item.id)).toEqual(['a', 'b']);
});
