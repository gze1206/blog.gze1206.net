import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';

import { DocumentList } from './DocumentList.js';

it('NOR-228 AC-6: 상태를 불러오는 동안 공개 글에 확인 중 배지를 둔다', () => {
  const documents = [
    {
      id: 'p',
      relativePath: 'drafts/p.md',
      label: 'p',
      title: '공개 글',
      kind: 'public-draft',
      updatedAt: '2026-11-15',
    },
    {
      id: 'n',
      relativePath: 'notes/n.md',
      label: 'n',
      title: '메모',
      kind: 'note',
      updatedAt: '2026-11-15',
    },
  ];
  const render = (loading: boolean) =>
    renderToStaticMarkup(
      <DocumentList
        documents={documents as never}
        onSelect={() => undefined}
        problems={[]}
        selectedId={null}
        {...({ statusesLoading: loading } as object)}
      />,
    );
  expect(render(true).match(/확인 중/gu)).toHaveLength(1);
  expect(render(false)).not.toContain('확인 중');
});

it('NOR-221 AC-4: 발행 글은 발행일, 초안은 수정일로 정렬하고 날짜 없는 발행 글은 뒤에 둔다', () => {
  const common = { kind: 'public-draft', category: '개발', label: '', updatedAt: '2026-01-01' };
  const documents = [
    {
      ...common,
      id: 'a',
      title: '오래된 발행',
      publishedAt: '2024-01-01',
      updatedAt: '2029-01-01',
    },
    { ...common, id: 'b', title: '날짜 없음' },
    { ...common, id: 'c', title: '새 발행', publishedAt: '2026-01-01' },
    { ...common, id: 'd', title: '초안', updatedAt: '2025-01-01', publishedAt: '2030-01-01' },
    { ...common, id: 'e', title: 'Alpha', publishedAt: '2026-01-01' },
  ];
  const html = renderToStaticMarkup(
    <DocumentList
      documents={documents}
      problems={[]}
      selectedId={null}
      onSelect={() => undefined}
      statuses={{ a: 'published', b: 'published', c: 'differs', d: 'unpublished', e: 'published' }}
    />,
  );
  const positions = ['새 발행', 'Alpha', '초안', '오래된 발행', '날짜 없음'].map((title) =>
    html.indexOf(title),
  );
  expect(positions).toEqual([...positions].sort((a, b) => a - b));
  expect(positions.every((position) => position >= 0)).toBe(true);
});

it('GH-240 AC-1 GH-240 AC-2: 시리즈 기준은 카테고리를 넘어 묶고 순서 없는 글을 별도로 유지한다', () => {
  const common = { kind: 'public-draft', label: '', updatedAt: '2026-01-01' };
  const documents = [
    { ...common, id: 'b', title: '둘째', category: 'B', series: 'story', seriesOrder: 2 },
    { ...common, id: 'a', title: '첫째', category: 'A', series: 'story', seriesOrder: 1 },
    { ...common, id: 'c', title: '독립', category: 'A' },
  ];
  const html = renderToStaticMarkup(
    <DocumentList
      documents={documents}
      problems={[]}
      selectedId={null}
      onSelect={() => undefined}
      initialGrouping="series"
    />,
  );
  expect(html).toContain('story');
  expect(html).toContain('시리즈 없음');
  expect(html.indexOf('첫째')).toBeLessThan(html.indexOf('둘째'));
});

it('GH-240 AC-4: 저장된 기준을 복원하고 저장소 오류는 무시한다', async () => {
  const { readGrouping, saveGrouping } = await import('./groupingPreference.js');
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  let saved = '';
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: () => saved,
      setItem: (_key: string, value: string) => {
        saved = value;
      },
    },
  });
  expect(readGrouping()).toBe('category');
  saveGrouping('series');
  expect(readGrouping()).toBe('series');
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    get: () => {
      throw new Error('denied');
    },
  });
  expect(readGrouping()).toBe('category');
  expect(() => saveGrouping('series')).not.toThrow();
  if (original) Object.defineProperty(globalThis, 'localStorage', original);
  else Reflect.deleteProperty(globalThis, 'localStorage');
});

it('GH-240 AC-2: 같은 이름의 시리즈와 미지정 그룹을 구별한다', () => {
  const common = { kind: 'public-draft', label: '', updatedAt: '2026-01-01' };
  const documents = [
    { ...common, id: 'a', title: '시리즈 글', series: '시리즈 없음' },
    { ...common, id: 'b', title: '독립 글' },
  ];
  const html = renderToStaticMarkup(
    <DocumentList
      documents={documents}
      problems={[]}
      selectedId={null}
      onSelect={() => undefined}
      initialGrouping="series"
    />,
  );
  expect(html).toContain('시리즈 없음 (시리즈)');
  expect(html).toContain('독립 글');
});
