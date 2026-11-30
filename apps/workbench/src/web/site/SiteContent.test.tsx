import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';

it('NOR-208 AC-6: 사이트 콘텐츠 목록은 컬렉션별로 묶고 새 항목을 만들 수 있다', async () => {
  const mod = await import('./SiteContent.js');
  expect(mod).toHaveProperty('SiteList');
  const html = renderToStaticMarkup(
    <mod.SiteList
      entries={[
        { collection: 'profile', id: 'profile', data: { name: '이름' } },
        { collection: 'series', id: 'a', data: { name: '시리즈 A' } },
      ]}
      onCreate={() => undefined}
      onSelect={() => undefined}
      selected={null}
    />,
  );
  for (const heading of ['프로필', '경력', '포트폴리오', '시리즈']) expect(html).toContain(heading);
  expect(html).toContain('시리즈 A');
  expect(html).toContain('aria-label="새 경력"');
  expect(html).not.toContain('aria-label="새 프로필"');
});

it('NOR-208 AC-7: 항목 폼은 칸과 검토 버튼을 보인다', async () => {
  const mod = await import('./SiteContent.js');
  expect(mod).toHaveProperty('SiteForm');
  const html = renderToStaticMarkup(
    <mod.SiteForm
      collection="profile"
      data={{ name: '이름', headline: '직함', introduction: '소개', skills: ['C#'], links: [] }}
      onChange={() => undefined}
    />,
  );
  for (const label of ['이름', '직함', '소개', '기술', '링크']) expect(html).toContain(label);
  expect(html).toContain('C#');
});

it('기술 그룹의 항목은 여러 줄로 편집한다', async () => {
  const { SiteForm } = await import('./SiteContent.js');
  const html = renderToStaticMarkup(
    <SiteForm
      collection="profile"
      data={{
        name: '이름',
        headline: '직함',
        introduction: '소개',
        skills: ['C#'],
        skillGroups: [{ title: '게임', items: ['첫째', '둘째'] }],
      }}
      onChange={() => undefined}
    />,
  );
  expect(html).toContain('aria-label="기술 그룹 1 설명(한 줄에 하나)"');
  expect(html).toContain('>첫째\n둘째</textarea>');
});

it('NOR-219 AC-1: 칸은 입력한 글(빈 줄·끝 공백)을 그대로 보인다', async () => {
  const mod = await import('./SiteContent.js');
  const html = renderToStaticMarkup(
    <mod.SiteForm
      collection="profile"
      data={{ name: '이름 ', headline: '직함', introduction: '소개', skills: ['C#'], links: [] }}
      drafts={{ name: '이름 ', skills: 'C#\n\n', about: '첫 문단\n\n' }}
      onChange={() => undefined}
    />,
  );
  expect(html).toContain('value="이름 "');
  expect(html).toContain('>C#\n\n</textarea>');
  expect(html).toContain('>첫 문단\n\n</textarea>');
});

it('NOR-219 AC-5: 포트폴리오 폼은 이미지 행과 썸네일에 올리기와 미리보기를 둔다', async () => {
  const mod = await import('./SiteContent.js');
  const html = renderToStaticMarkup(
    <mod.SiteForm
      collection="portfolio"
      data={{
        title: '작업',
        summary: '요약',
        stack: ['C#'],
        media: [{ src: '/img/portfolio/a-12345678.png', alt: '화면', width: 2, height: 3 }],
        thumbnail: '/img/portfolio/a-12345678.png',
      }}
      onChange={() => undefined}
    />,
  );
  expect(html).toContain('aria-label="이미지 1 파일"');
  expect(html).toContain('aria-label="썸네일 파일"');
  expect(html).toContain('alt="이미지 1 미리보기"');
  expect(html).toContain('src="/api/site/images/a-12345678.png"');
});

it('NOR-220 AC-3: 경력·포트폴리오는 기존 항목도 파일 이름을 고치고, 시리즈는 새 항목만 고친다', async () => {
  const mod = await import('./SiteContent.js');
  expect(mod).toHaveProperty('FileNameField');
  const FileNameField = Reflect.get(mod, 'FileNameField') as (props: {
    collection: string;
    isNew: boolean;
    value: string;
    onChange: (value: string) => void;
  }) => React.ReactElement | null;
  const render = (collection: string, isNew: boolean) =>
    renderToStaticMarkup(
      <FileNameField collection={collection} isNew={isNew} onChange={() => undefined} value="a" />,
    );
  expect(render('portfolio', false)).toContain('파일 이름');
  expect(render('experience', false)).toContain('파일 이름');
  expect(render('series', false)).toBe('');
  expect(render('series', true)).toContain('파일 이름');
  expect(render('profile', false)).toBe('');
});

it('NOR-257 AC-3: 수록 선택은 공개 저장소 보관을 바꾸지 않는다고 안내한다', async () => {
  const { SiteForm } = await import('./SiteContent.js');
  const html = renderToStaticMarkup(
    <SiteForm
      collection="portfolio"
      data={{ title: '작업', summary: '소개', stack: ['C#'] }}
      onChange={() => undefined}
    />,
  );
  expect(html).toContain('두 곳에서 제외해도 프로젝트 정보는 공개 저장소에 남습니다.');
});

it('NOR-208 AC-10: 사이트 목록은 날짜와 제목으로 정렬하고 누락을 뒤에 둔다', async () => {
  const { SiteList } = await import('./SiteContent.js');
  const entries = [
    {
      collection: 'experience' as const,
      id: 'z',
      data: {
        organization: '옛 회사',
        period: '2020.01 – 2021.01',
        endDate: '2021-01-01',
        visible: false,
      },
    },
    {
      collection: 'experience' as const,
      id: 'a',
      data: { organization: '진행 회사', period: '2024.01 – 현재', endDate: null, visible: true },
    },
    { collection: 'experience' as const, id: 'm', data: { organization: '날짜 미상 회사' } },
    {
      collection: 'portfolio' as const,
      id: 'z',
      data: { title: '오래된 포트폴리오', period: '2020.01 – 2025.01' },
    },
    {
      collection: 'portfolio' as const,
      id: 'a',
      data: { title: '새 포트폴리오', period: '2024.01 – 2024.02' },
    },
    { collection: 'portfolio' as const, id: 'm', data: { title: '날짜 미상 포트폴리오' } },
    { collection: 'series' as const, id: 'a', data: { name: 'Zebra' } },
    { collection: 'series' as const, id: 'z', data: { name: 'Alpha' } },
  ];
  const html = renderToStaticMarkup(
    <SiteList
      entries={entries}
      onCreate={() => undefined}
      onSelect={() => undefined}
      selected={null}
    />,
  );
  for (const [first, second] of [
    ['진행 회사', '옛 회사'],
    ['옛 회사', '날짜 미상 회사'],
    ['새 포트폴리오', '오래된 포트폴리오'],
    ['오래된 포트폴리오', '날짜 미상 포트폴리오'],
    ['Alpha', 'Zebra'],
  ] as const) {
    expect(html.indexOf(first)).toBeGreaterThan(-1);
    expect(html.indexOf(first)).toBeLessThan(html.indexOf(second));
  }
});

it('NOR-208 AC-11: 사이트 시리즈 목록에 공개 활동일 정렬을 적용한다', async () => {
  const { SiteList } = await import('./SiteContent.js');
  const html = renderToStaticMarkup(
    <SiteList
      entries={[
        { collection: 'series', id: 'old', data: { name: 'Alpha' } },
        { collection: 'series', id: 'new', data: { name: 'Zulu' } },
      ]}
      seriesActivity={{ old: '2024-01-01', new: '2026-01-01' }}
      onCreate={() => undefined}
      onSelect={() => undefined}
      selected={null}
    />,
  );
  expect(html.indexOf('Zulu')).toBeGreaterThan(-1);
  expect(html.indexOf('Zulu')).toBeLessThan(html.indexOf('Alpha'));
});
