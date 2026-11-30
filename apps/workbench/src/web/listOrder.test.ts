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
  const docs: (DocumentSummary & { series: string; seriesOrder: number })[] = [
    {
      id: '1',
      series: 'guide',
      seriesOrder: 1,
      title: '첫 편',
      label: '',
      kind: 'public-draft',
      updatedAt: '2025-01-01',
      publishedAt: '2025-01-01',
    },
    {
      id: '2',
      series: 'guide',
      seriesOrder: 2,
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

it('NOR-221 AC-5: 시간대가 있는 잘못된 달력 날짜는 뒤에 두고 윤일과 올바른 시간은 유지한다', () => {
  const docs = [
    {
      id: 'bad',
      title: '잘못된 날짜',
      kind: 'public-draft',
      label: '',
      updatedAt: '2030-02-30T12:00:00+09:00',
    },
    {
      id: 'old',
      title: '올바른 날짜',
      kind: 'public-draft',
      label: '',
      updatedAt: '2024-02-29T23:30:00+09:00',
    },
    {
      id: 'new',
      title: '새 날짜',
      kind: 'public-draft',
      label: '',
      updatedAt: '2025-03-01T00:00:00Z',
    },
  ];
  expect(sortDocuments(docs, {}).map((item) => item.id)).toEqual(['new', 'old', 'bad']);
  const published = docs.map((doc) => ({
    ...doc,
    publishedAt: doc.updatedAt,
    updatedAt: '2040-01-01',
  }));
  expect(
    sortDocuments(published, { bad: 'published', old: 'differs', new: 'published' }).map(
      (item) => item.id,
    ),
  ).toEqual(['new', 'old', 'bad']);
});

it('NOR-208 AC-11: 공개 시리즈의 최신 발행일을 우선하고 날짜 없는 시리즈는 이름순이다', () => {
  const entries: SiteEntryData[] = [
    { collection: 'series', id: 'a', data: { name: 'Alpha' } },
    { collection: 'series', id: 'z', data: { name: 'Zulu' } },
    { collection: 'series', id: 'b', data: { name: 'Beta' } },
    { collection: 'series', id: 'c', data: { name: 'Gamma' } },
  ];
  const activity = { z: '2025-01-01', b: '2026-04-01T12:00:00+09:00', c: '2030-02-30T03:00:00Z' };
  expect(sortSiteEntries(entries, activity).map((e) => e.id)).toEqual(['b', 'z', 'a', 'c']);
});

it('NOR-221 AC-5: 지원하지 않는 비표준 날짜와 Z가 붙은 잘못된 날짜를 뒤로 둔다', () => {
  const docs = [
    { id: 'slash', title: 'slash', kind: 'note', label: '', updatedAt: '2030/02/30 12:00' },
    { id: 'z', title: 'z', kind: 'note', label: '', updatedAt: '2030-02-30Z' },
    { id: 'valid', title: 'valid', kind: 'note', label: '', updatedAt: '2024-02-29T10:00:00Z' },
  ];
  expect(sortDocuments(docs, {}).map((item) => item.id)[0]).toBe('valid');
});

it('NOR-221 AC-5: 표준 UTC·Date 문자열은 유지하되 잘못된 날짜는 정렬 근거에서 제외한다', () => {
  const docs = [
    {
      id: 'bad',
      title: 'bad',
      kind: 'note',
      label: '',
      updatedAt: 'Fri, 30 Feb 2024 12:00:00 GMT',
    },
    { id: 'old', title: 'old', kind: 'note', label: '', updatedAt: '2023-01-01' },
    {
      id: 'rfc',
      title: 'rfc',
      kind: 'note',
      label: '',
      updatedAt: 'Thu, 29 Feb 2024 12:00:00 GMT',
    },
    {
      id: 'date',
      title: 'date',
      kind: 'note',
      label: '',
      updatedAt: 'Thu Feb 29 2024 13:00:00 GMT+0000 (Coordinated Universal Time)',
    },
  ];
  expect(sortDocuments(docs, {}).map((item) => item.id)).toEqual(['date', 'rfc', 'old', 'bad']);
});

it('NOR-208 AC-11: 시리즈 활동일 동률과 날짜 없는 항목은 제목순이다', () => {
  const entries: SiteEntryData[] = [
    { collection: 'series', id: 'z', data: { name: 'Zulu' } },
    { collection: 'series', id: 'a', data: { name: 'Alpha' } },
    { collection: 'series', id: 'y', data: { name: 'Yankee' } },
    { collection: 'series', id: 'b', data: { name: 'Beta' } },
  ];
  expect(
    sortSiteEntries(entries, { z: '2025-01-01', a: '2025-01-01' }).map((item) => item.id),
  ).toEqual(['a', 'z', 'b', 'y']);
});

it('NOR-208 AC-12: 포트폴리오는 중요도·시작월·공개 ID 기준을 따르며 수록 제외도 표시한다', () => {
  const entries: SiteEntryData[] = [
    {
      collection: 'portfolio',
      id: 'no-priority-new',
      data: { title: '최신 미지정', period: '2028.01 – 현재' },
    },
    {
      collection: 'portfolio',
      id: 'zero-old',
      data: { title: '오래된 0', priority: 0, period: '2020.01 – 2021.01' },
    },
    {
      collection: 'portfolio',
      id: 'z',
      data: { title: '가 제목', priority: 0, period: '2025.01 – 현재' },
    },
    {
      collection: 'portfolio',
      id: 'a',
      data: { title: '하 제목', priority: 0, period: '2025.01 – 현재', showInPortfolio: false },
    },
    { collection: 'portfolio', id: 'one-missing', data: { title: '기간 없음', priority: 1 } },
    {
      collection: 'portfolio',
      id: 'one-invalid',
      data: { title: '잘못된 기간', priority: 1, period: '2030.01 – 2020.01' },
    },
    { collection: 'portfolio', id: 'no-priority-missing', data: { title: '모두 미지정' } },
  ];
  expect(sortSiteEntries(entries).map((entry) => entry.id)).toEqual([
    'a',
    'z',
    'zero-old',
    'one-invalid',
    'one-missing',
    'no-priority-new',
    'no-priority-missing',
  ]);
});
