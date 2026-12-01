import { describe, expect, it } from 'vitest';

it('기술 그룹은 한영 선택 필드로 보존하고 구형 프로필도 읽는다', async () => {
  const { profileSchema } = await import('./index.ts');
  const legacy = { name: '이름', headline: '직함', introduction: '소개', skills: ['C#'] };
  expect(profileSchema.parse(legacy).skillGroups).toBeUndefined();
  const skillGroups = [{ title: '게임', items: ['클라이언트 개발'] }];
  const english = [{ title: 'Games', items: ['Client development'] }];
  const parsed = profileSchema.parse({
    ...legacy,
    skillGroups,
    en: { headline: 'Dev', introduction: 'Intro', skillGroups: english },
  });
  expect(parsed.skillGroups).toEqual(skillGroups);
  expect(parsed.en?.skillGroups).toEqual(english);
});

describe('NOR-277 링크 표시명', () => {
  it('NOR-277 AC-4: label·labelEn 은 선택이며 길이와 URL 개수를 검증한다', async () => {
    const { portfolioSchema } = await import('./index.ts');
    const base = { title: 't', summary: 's', stack: ['C#'] };
    const ok = (links: unknown[]) => portfolioSchema.safeParse({ ...base, links }).success;
    const steam = 'https://store.steampowered.com/app/1/';
    expect(ok([{ demo: steam }])).toBe(true);
    expect(ok([{ demo: steam, label: '스팀 상점 페이지' }])).toBe(true);
    expect(ok([{ demo: steam, label: '스팀 상점 페이지', labelEn: 'Steam store page' }])).toBe(
      true,
    );
    expect(ok([{ demo: steam, label: '' }])).toBe(false);
    expect(ok([{ demo: steam, label: '가'.repeat(25) }])).toBe(false);
    expect(ok([{ demo: steam, label: '가'.repeat(24) }])).toBe(true);
    expect(ok([{ demo: steam, labelEn: 'Steam' }])).toBe(false);
    expect(ok([{ demo: steam, repo: 'https://github.com/x', label: '둘 중 하나' }])).toBe(false);
    expect(ok([{ label: '주소 없음' }])).toBe(false);
  });
});

describe('NOR-279 링크 종류 play·store', () => {
  it('NOR-279 AC-1: play·store 는 http(s) 만 받고 URL 개수와 label 규칙에 포함한다', async () => {
    const { portfolioSchema } = await import('./index.ts');
    const base = { title: 't', summary: 's', stack: ['C#'] };
    const ok = (links: unknown[]) => portfolioSchema.safeParse({ ...base, links }).success;
    const game = 'https://noru0806.itch.io/glitch-trick';
    expect(ok([{ play: game }])).toBe(true);
    expect(ok([{ store: game, label: '스토어', labelEn: 'Store' }])).toBe(true);
    expect(ok([{ play: 'javascript:alert(1)' }])).toBe(false);
    expect(ok([{ store: 'mailto:a@b.test' }])).toBe(false);
    expect(ok([{ play: game, store: game, label: '둘' }])).toBe(false);
  });
});

describe('사이트 콘텐츠 계약', () => {
  it('사례와 중요도는 검증하고 입력 순서를 보존한다', async () => {
    const { portfolioSchema } = await import('./index.ts');
    const base = {
      title: 't',
      summary: 's',
      stack: ['C#'],
      priority: 1,
      cases: [
        { title: '첫 사례', situation: '상황', task: '과제', action: '행동', result: '결과' },
        { title: '둘째 사례', situation: '상황', task: '과제', action: '행동', result: '결과' },
      ],
    };
    expect(portfolioSchema.parse(base).cases.map((item) => item.title)).toEqual([
      '첫 사례',
      '둘째 사례',
    ]);
    expect(portfolioSchema.safeParse({ ...base, priority: -1 }).success).toBe(false);
  });
  it('NOR-208 AC-1: 프로필·경력·포트폴리오 스키마와 자리를 내보낸다', async () => {
    const contract = await import('./index.ts');
    expect(contract).toHaveProperty('SITE_COLLECTIONS');
    const site = (contract as unknown as Record<string, unknown>)['SITE_COLLECTIONS'] as Record<
      string,
      { schema: unknown; path: string }
    >;
    expect(Object.keys(site).sort()).toEqual(['experience', 'portfolio', 'profile', 'series']);
    expect(site['profile']?.path).toBe('apps/blog/src/content/profile.json');
    expect(site['series']?.path).toBe('apps/blog/src/content/series');
    expect(site['series']?.schema).toBe(contract.seriesSchema);
  });

  it('NOR-208 AC-1: 경력은 끝난 날짜가 없으면 null 로 읽는다', async () => {
    const contract = (await import('./index.ts')) as unknown as Record<
      string,
      { parse: (value: unknown) => { endDate: unknown } }
    >;
    const experience = contract['experienceSchema'];
    expect(experience).toBeDefined();
    const parsed = experience?.parse({
      organization: '회사',
      role: '개발',
      period: '2020.01 – 현재',
      highlights: ['일'],
      visible: true,
    });
    expect(parsed?.endDate).toBeNull();
  });
});

describe('사이트 콘텐츠 주소 검사', () => {
  const profile = (url: string) => ({
    name: 'n',
    headline: 'h',
    introduction: 'i',
    skills: ['s'],
    links: [{ label: 'l', url }],
  });
  const portfolio = (extra: Record<string, unknown>) => ({
    title: 't',
    summary: 's',
    stack: ['a'],
    ...extra,
  });

  it('NOR-208 AC-8: 프로필 링크는 http(s)·mailto 만 받는다', async () => {
    const { profileSchema } = await import('./index.ts');
    for (const url of ['https://github.com/x', 'http://a.test/', 'mailto:a@b.test'])
      expect(profileSchema.safeParse(profile(url)).success, url).toBe(true);
    for (const url of [
      'javascript:alert(1)',
      'JaVaScRiPt:alert(1)',
      'data:text/html,x',
      'java\tscript:alert(1)',
      ' javascript:alert(1)',
    ])
      expect(profileSchema.safeParse(profile(url)).success, url).toBe(false);
  });

  it('NOR-208 AC-8: 포트폴리오 링크는 http(s) 만, 이미지는 사이트 안 경로만 받는다', async () => {
    const { portfolioSchema } = await import('./index.ts');
    const ok = (extra: Record<string, unknown>) =>
      portfolioSchema.safeParse(portfolio(extra)).success;
    expect(ok({ links: [{ repo: 'https://github.com/x' }] })).toBe(true);
    expect(ok({ links: [{ repo: 'mailto:a@b.test' }] })).toBe(false);
    expect(ok({ links: [{ demo: 'javascript:alert(1)' }] })).toBe(false);
    const media = (src: string) => ({ media: [{ src, alt: 'a', width: 1, height: 1 }] });
    expect(ok(media('/img/portfolio/a.webp'))).toBe(true);
    for (const src of [
      'https://evil.test/a.png',
      '//evil.test/a.png',
      '/img/../x.png',
      'img/a.png',
    ])
      expect(ok(media(src)), src).toBe(false);
    expect(ok({ thumbnail: '/img/a.webp' })).toBe(true);
    expect(ok({ thumbnail: 'javascript:alert(1)' })).toBe(false);
  });

  it('NOR-272 AC-1: placeholderLabel 은 선택이고 빈 문자열과 16자 초과는 거절한다', async () => {
    const { portfolioSchema } = await import('./index.ts');
    const ok = (extra: Record<string, unknown>) =>
      portfolioSchema.safeParse(portfolio(extra)).success;
    expect(ok({})).toBe(true);
    expect(ok({ placeholderLabel: '플레이어블 광고' })).toBe(true);
    expect(ok({ placeholderLabel: '' })).toBe(false);
    expect(ok({ placeholderLabel: 'a'.repeat(17) })).toBe(false);
    const en = (extra: Record<string, unknown>) => ok({ en: { summary: 's', ...extra } });
    expect(en({ placeholderLabel: 'Playable Ads' })).toBe(true);
    expect(en({ placeholderLabel: '' })).toBe(false);
    expect(en({ placeholderLabel: 'a'.repeat(17) })).toBe(false);
  });
});
