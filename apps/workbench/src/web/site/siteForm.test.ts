import { describe, expect, it } from 'vitest';

it('한영 기술 그룹을 행에서 편집하고 배열로 되돌린다', async () => {
  const { SITE_FIELDS, applyFormValue, toFormValue } = await form();
  for (const key of ['skillGroups', 'en.skillGroups']) {
    const field = SITE_FIELDS.profile.find((item) => item.key === key);
    if (!field || field.type !== 'rows') throw new Error('missing group editor');
    const data = key.startsWith('en.')
      ? { en: { skillGroups: [{ title: 'Games', items: ['one', 'two'] }] } }
      : { skillGroups: [{ title: '게임', items: ['하나', '둘'] }] };
    const rows = toFormValue(field, data);
    expect(Array.isArray(rows) && rows[0]?.items).toContain('\n');
    expect(applyFormValue(data, field, rows)).toEqual(data);
  }
});

async function form() {
  const mod = await import('./siteForm.js');
  expect(mod).toHaveProperty('SITE_FIELDS');
  return mod;
}

describe('사이트 콘텐츠 폼', () => {
  it('프로젝트 중요도와 사례를 편집해 숫자와 입력 순서로 저장한다', async () => {
    const { SITE_FIELDS, applyFormValue, toFormValue } = await form();
    const priority = SITE_FIELDS.portfolio.find((field) => field.key === 'priority');
    const cases = SITE_FIELDS.portfolio.find((field) => field.key === 'cases');
    expect(priority).toBeDefined();
    expect(cases?.type).toBe('rows');
    if (!priority) throw new Error('missing priority');
    expect(toFormValue(priority, { priority: 2 })).toBe('2');
    expect(applyFormValue({}, priority, '2')).toEqual({ priority: 2 });
  });
  it('NOR-208 AC-7: 컬렉션마다 칸을 정의한다', async () => {
    const { SITE_FIELDS } = await form();
    expect(SITE_FIELDS.profile.map((field) => field.key)).toEqual(
      expect.arrayContaining(['name', 'headline', 'introduction', 'skills', 'about', 'links']),
    );
    expect(SITE_FIELDS.experience.find((field) => field.key === 'visible')?.type).toBe('boolean');
    expect(SITE_FIELDS.portfolio.find((field) => field.key === 'media')?.type).toBe('rows');
    // 영어 칸(NOR-252)이 뒤에 붙는다.
    expect(SITE_FIELDS.series.map((field) => field.key)).toEqual([
      'name',
      'slug',
      'description',
      'en.name',
      'en.description',
    ]);
  });

  it('NOR-208 AC-7: 목록은 한 줄에 하나, 문단은 빈 줄로 나눈다', async () => {
    const { SITE_FIELDS, toFormValue, applyFormValue } = await form();
    const skills = SITE_FIELDS.profile.find((field) => field.key === 'skills');
    const about = SITE_FIELDS.profile.find((field) => field.key === 'about');
    if (!skills || !about) throw new Error('missing field');
    expect(toFormValue(skills, { skills: ['C#', 'Unity'] })).toBe('C#\nUnity');
    expect(applyFormValue({ skills: [] }, skills, ' C# \n\nUnity\n')).toEqual({
      skills: ['C#', 'Unity'],
    });
    expect(toFormValue(about, { about: ['첫 문단', '둘째 문단'] })).toBe('첫 문단\n\n둘째 문단');
    expect(applyFormValue({}, about, '첫 문단\n이어서\n\n\n둘째 문단')).toEqual({
      about: ['첫 문단\n이어서', '둘째 문단'],
    });
  });

  it('NOR-208 AC-7: 비운 선택 칸은 키를 지우고, 화면에 없는 필드는 남긴다', async () => {
    const { SITE_FIELDS, applyFormValue } = await form();
    const tagline = SITE_FIELDS.profile.find((field) => field.key === 'tagline');
    if (!tagline) throw new Error('missing field');
    expect(applyFormValue({ name: 'n', tagline: 't', extra: 1 }, tagline, '  ')).toEqual({
      name: 'n',
      extra: 1,
    });
  });

  it('NOR-208 AC-7: 행 목록은 빈 선택 칸을 빼고 숫자 칸은 숫자로 쓴다', async () => {
    const { SITE_FIELDS, toFormValue, applyFormValue } = await form();
    const media = SITE_FIELDS.portfolio.find((field) => field.key === 'media');
    if (!media) throw new Error('missing field');
    const rows = [{ src: '/a.webp', alt: '그림', width: '960', height: '600', caption: '' }];
    expect(applyFormValue({}, media, rows)).toEqual({
      media: [{ src: '/a.webp', alt: '그림', width: 960, height: 600 }],
    });
    expect(
      toFormValue(media, { media: [{ src: '/a.webp', alt: '그림', width: 960, height: 600 }] }),
    ).toMatchObject([{ src: '/a.webp', alt: '그림', width: '960', height: '600', caption: '' }]);
  });

  it('NOR-208 AC-6: 새 항목은 컬렉션의 빈 틀에서 시작한다', async () => {
    const { newSiteData } = await form();
    expect(newSiteData('series')).toEqual({ name: '', slug: '', description: '' });
    expect(newSiteData('experience')).toMatchObject({ highlights: [], visible: true });
  });
});

it('NOR-208 AC-9: 행 목록을 고쳐도 행에 있던 화면 밖 필드는 남는다', async () => {
  const { SITE_FIELDS, toFormValue, applyFormValue } = await form();
  const links = SITE_FIELDS.profile.find((field) => field.key === 'links');
  if (!links) throw new Error('missing field');
  const data = { links: [{ label: 'GitHub', url: 'https://github.com/x', icon: 'gh' }] };
  const rows = toFormValue(links, data) as Record<string, string>[];
  const edited = rows.map((row) => ({ ...row, label: '깃허브' }));
  expect(applyFormValue(data, links, edited)).toEqual({
    links: [{ label: '깃허브', url: 'https://github.com/x', icon: 'gh' }],
  });
});

it('NOR-236 AC-3: 경력 기간은 모양만 다른 입력을 표준 형식으로 고친다', async () => {
  const { SITE_FIELDS } = await form();
  const field = SITE_FIELDS.experience.find((entry) => entry.key === 'period');
  // 고치기는 칸을 떠날 때 한다. 입력하는 도중(2025.1 → 2025.10)에 고치면 글자가 바뀐다.
  const normalize = field !== undefined && 'normalize' in field ? field.normalize : undefined;
  expect(normalize).toBeTypeOf('function');
  if (normalize === undefined) return;
  expect(normalize('2025.05 - 2025.09')).toBe('2025.05 – 2025.09');
  expect(normalize('2025.5-2025.9')).toBe('2025.05 – 2025.09');
  expect(normalize(' 2025.05 ~ 현재 ')).toBe('2025.05 – 현재');
  expect(normalize('2025.05—2025.09')).toBe('2025.05 – 2025.09');
  expect(normalize('2025.05 – 2025.09')).toBe('2025.05 – 2025.09');
  // 고칠 수 없는 입력은 그대로 둔다. 계약 검사가 오류를 보여 준다.
  expect(normalize('2025.05 -')).toBe('2025.05 -');
  expect(normalize('언젠가')).toBe('언젠가');
});

it('NOR-237 AC-1: 포트폴리오 기간도 표준 형식으로 고친다', async () => {
  const { SITE_FIELDS } = await form();
  const field = SITE_FIELDS.portfolio.find((entry) => entry.key === 'period');
  const normalize = field !== undefined && 'normalize' in field ? field.normalize : undefined;
  expect(normalize).toBeTypeOf('function');
  expect(normalize?.('2026.04 ~ 2026.12')).toBe('2026.04 – 2026.12');
});

it('NOR-252 AC-6: 영어 칸은 en 안의 값을 읽고 쓰고, 모두 비우면 en 을 지운다', async () => {
  const { SITE_FIELDS, applyFormValue, toFormValue } = await form();
  for (const collection of ['profile', 'experience', 'portfolio', 'series'] as const)
    expect(
      SITE_FIELDS[collection].some((field) => field.key.startsWith('en.')),
      collection,
    ).toBe(true);
  const headline = SITE_FIELDS.profile.find((field) => field.key === 'en.headline');
  const intro = SITE_FIELDS.profile.find((field) => field.key === 'en.introduction');
  expect(headline).toBeDefined();
  expect(intro).toBeDefined();
  if (headline === undefined || intro === undefined) return;
  const base = {
    name: '이름',
    en: { headline: 'Dev', introduction: 'Hi', linkLabels: { 이메일: 'Email' } },
  };
  expect(toFormValue(headline, base)).toBe('Dev');
  expect(applyFormValue(base, headline, 'Developer')['en']).toEqual({
    headline: 'Developer',
    introduction: 'Hi',
    linkLabels: { 이메일: 'Email' },
  });
  const highlights = SITE_FIELDS.experience.find((field) => field.key === 'en.highlights');
  expect(highlights?.type).toBe('lines');
  const cleared = applyFormValue(
    applyFormValue({ name: '이름', en: { headline: 'Dev', introduction: 'Hi' } }, headline, ''),
    intro,
    '',
  );
  expect(cleared).toEqual({ name: '이름' });
});

it('NOR-257 AC-3: 기존 수록 설정을 표시하고 두 설정을 독립적으로 저장한다', async () => {
  const { SITE_FIELDS, applyFormValue, toFormValue, newSiteData } = await form();
  const fields = ['showInPortfolio', 'showInResume'].map((key) => {
    const field = SITE_FIELDS.portfolio.find((item) => item.key === key);
    if (!field || field.type !== 'boolean') throw new Error(`missing ${key}`);
    return field;
  });
  const [portfolio, resume] = fields;
  if (!portfolio || !resume) throw new Error('missing selection fields');
  for (const field of fields) expect(toFormValue(field, {})).toBe(true);
  let data: Record<string, unknown> = { title: '기존', extra: '보존' };
  data = applyFormValue(data, portfolio, false);
  data = applyFormValue(data, resume, true);
  expect(data).toEqual({
    title: '기존',
    extra: '보존',
    showInPortfolio: false,
    showInResume: true,
  });
  expect(toFormValue(portfolio, data)).toBe(false);
  expect(toFormValue(resume, data)).toBe(true);
  expect(toFormValue(portfolio, newSiteData('portfolio'))).toBe(true);
});

describe('NOR-259 요약 필드 칸', () => {
  it('NOR-259 AC-8: 경력과 포트폴리오 폼이 한 줄 설명·팀·성과·기술 칸을 한영으로 제공한다', async () => {
    const { SITE_FIELDS } = await form();
    const keys = (collection: 'experience' | 'portfolio') =>
      SITE_FIELDS[collection].map((field) => field.key);
    expect(keys('portfolio')).toEqual(
      expect.arrayContaining([
        'tagline',
        'team',
        'achievement',
        'en.tagline',
        'en.team',
        'en.achievement',
      ]),
    );
    expect(keys('experience')).toEqual(
      expect.arrayContaining([
        'summary',
        'team',
        'stack',
        'projects',
        'en.summary',
        'en.team',
        'en.stack',
      ]),
    );
  });

  it('NOR-259 AC-14: 선택 목록 칸을 비우면 키를 지운다', async () => {
    const { SITE_FIELDS, applyFormValue } = await form();
    for (const key of ['stack', 'projects']) {
      const field = SITE_FIELDS.experience.find((item) => item.key === key);
      if (!field) throw new Error(`missing ${key}`);
      const data = { organization: '회사', [key]: ['값'] };
      expect(applyFormValue(data, field, '')).toEqual({ organization: '회사' });
      expect(applyFormValue(data, field, '하나\n둘')).toEqual({
        organization: '회사',
        [key]: ['하나', '둘'],
      });
    }
  });
});

describe('경력 구분 선택 목록', () => {
  it('NOR-262 AC-3: 구분은 경력·학력 선택 목록이고 비우면 키를 쓰지 않는다', async () => {
    const { SITE_FIELDS, applyFormValue } = await form();
    const field = SITE_FIELDS.experience.find((item) => item.key === 'kind');
    expect(field).toMatchObject({ type: 'select' });
    if (field?.type !== 'select') throw new Error('kind is not a select');
    expect(field.options.map((option) => option.value)).toEqual(['experience', 'education']);
    expect(applyFormValue({ organization: 'a' }, field, 'education')).toEqual({
      organization: 'a',
      kind: 'education',
    });
    expect(applyFormValue({ organization: 'a', kind: 'education' }, field, '')).toEqual({
      organization: 'a',
    });
  });

  it('NOR-262 AC-4: 키가 없는 구분은 경력으로 보인다', async () => {
    const { SITE_FIELDS, toFormValue } = await form();
    const field = SITE_FIELDS.experience.find((item) => item.key === 'kind');
    if (!field) throw new Error('missing kind');
    expect(toFormValue(field, { organization: 'a' })).toBe('experience');
    expect(toFormValue(field, { kind: 'education' })).toBe('education');
  });
});

describe('NOR-272 플레이스홀더 표기 칸', () => {
  it('NOR-272 AC-4: 포트폴리오 폼이 한영 placeholderLabel 칸을 제공한다', async () => {
    const { SITE_FIELDS } = await form();
    const keys = SITE_FIELDS.portfolio.map((field) => field.key);
    expect(keys).toEqual(expect.arrayContaining(['placeholderLabel', 'en.placeholderLabel']));
  });
});

describe('NOR-277 링크 표시명 칸', () => {
  it('NOR-277 AC-6: 포트폴리오 링크 행에 label·labelEn 열이 있다', async () => {
    const { SITE_FIELDS } = await form();
    const links = SITE_FIELDS.portfolio.find((field) => field.key === 'links');
    if (links?.type !== 'rows') throw new Error('links 는 rows 여야 한다');
    expect(links.columns.map((column) => column.key)).toEqual(
      expect.arrayContaining(['label', 'labelEn']),
    );
  });
});

describe('NOR-279 링크 종류 칸', () => {
  it('NOR-279 AC-3: 포트폴리오 링크 행에 play·store 열이 있다', async () => {
    const { SITE_FIELDS } = await form();
    const links = SITE_FIELDS.portfolio.find((field) => field.key === 'links');
    if (links?.type !== 'rows') throw new Error('links 는 rows 여야 한다');
    expect(links.columns.map((column) => column.key)).toEqual(
      expect.arrayContaining(['play', 'store']),
    );
  });
});
