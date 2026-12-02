import { expect, it, vi } from 'vitest';
import PDFDocument from 'pdfkit';
import { makeResume, renderResumePdf } from './index.ts';

it('공개 프로젝트 소개의 안전한 링크를 표시명과 PDF 링크로 출력한다', async () => {
  const project = {
    title: '샘플 프로젝트',
    summary: '[행사 링크](https://example.com/event)에 참여했습니다',
  };
  const text = vi.spyOn(PDFDocument.prototype, 'text');
  try {
    const bytes = await renderResumePdf(
      makeResume({
        profile: { name: '이름', headline: '직함', introduction: '소개', skills: ['C#'] },
        experiences: [],
        projects: [{ id: 'glitch', data: { ...project, stack: ['C#'] } }],
      }),
    );
    const rendered = text.mock.calls.map(([value]) => String(value)).join('');
    expect(rendered).toContain('행사 링크');
    expect(rendered).not.toContain('[행사 링크]');
    expect(rendered).not.toContain('https://example.com/event');
    expect(rendered).toContain('기술 스택');
    expect(
      (bytes.toString('latin1').match(/\/URI \(https:\/\/example\.com\/event\)/g) ?? []).length,
    ).toBe(1);
  } finally {
    text.mockRestore();
  }
});

it('NOR-256 AC-3: 기술 그룹과 여러 프로젝트의 모든 사례 내용을 표시한다', async () => {
  const groups = Array.from({ length: 3 }, (_, i) => ({
    title: `그룹${i}`,
    items: [`기술설명${i}`],
  }));
  const projects = Array.from({ length: 5 }, (_, i) => ({
    id: `project-${i}`,
    data: {
      title: `프로젝트${i}`,
      summary: '[링크](https://example.com)',
      stack: ['C#'],
      cases: Array.from({ length: 3 }, (_, j) => ({
        title: `사례${i}-${j}`,
        situation: `상황${i}-${j}`,
        task: `과제${i}-${j}`,
        action: `행동${i}-${j}`,
        result: `결과${i}-${j}`,
      })),
    },
  }));
  const text = vi.spyOn(PDFDocument.prototype, 'text');
  try {
    const pdf = await renderResumePdf(
      makeResume({
        profile: {
          name: '이름',
          headline: '직함',
          introduction: '소개',
          skills: ['C#'],
          skillGroups: groups,
        },
        experiences: [],
        projects,
      }),
    );
    const rendered = text.mock.calls.map(([value]) => String(value)).join('');
    for (const group of groups) expect(rendered).toContain(group.title + group.items[0]);
    for (const { data } of projects)
      for (const item of data.cases)
        for (const value of Object.values(item)) expect(rendered).toContain(value);
    expect((pdf.toString('latin1').match(/\/Type \/Page\b/g) ?? []).length).toBeGreaterThan(2);
  } finally {
    text.mockRestore();
  }
});

it('NOR-256 AC-4: 긴 한글을 보존하면서 글꼴 폭 캐시를 누적하지 않는다', async () => {
  const intro = Array.from({ length: 5000 }, (_, i) =>
    String.fromCharCode(44032 + ((i * 137) % 11172)),
  ).join('');
  const text = vi.spyOn(PDFDocument.prototype, 'text');
  try {
    const pdf = await renderResumePdf(
      makeResume({
        profile: { name: '이름', headline: '개발자', introduction: intro, skills: ['C#'] },
        experiences: [],
        projects: [],
      }),
    );
    expect(text.mock.calls.map(([value]) => String(value)).join('')).toContain(intro);
    const contexts = text.mock.contexts as unknown as { options: { fontLayoutCache?: boolean } }[];
    expect(contexts[0]?.options.fontLayoutCache).toBe(false);
    expect((pdf.toString('latin1').match(/\/Type \/Page\b/g) ?? []).length).toBeGreaterThan(1);
  } finally {
    text.mockRestore();
  }
}, 15000);

it('빈 첫 줄 뒤의 링크에 유효한 주석을 넣는다', async () => {
  const pdf = await renderResumePdf(
    makeResume({
      profile: {
        name: '이름',
        headline: '직함',
        introduction: '소개',
        skills: ['C#'],
        links: [{ label: '\n링크', url: 'https://example.com/first' }],
      },
      experiences: [],
      projects: [],
    }),
  );
  const text = pdf.toString('latin1');
  expect(text).toContain('/URI (https://example.com/first)');
  const rect = /\/Rect \[([^\]]+)\]/.exec(text)?.[1]?.split(/\s+/).map(Number) ?? [];
  expect((rect[2] ?? 0) - (rect[0] ?? 0)).toBeGreaterThan(0);
});

it('공백만 있는 링크 라벨은 주소를 표시하고 유효한 주석을 넣는다', async () => {
  const pdf = await renderResumePdf(
    makeResume({
      profile: {
        name: '이름',
        headline: '직함',
        introduction: '소개',
        skills: ['C#'],
        links: [{ label: '   ', url: 'https://example.com/blank' }],
      },
      experiences: [],
      projects: [],
    }),
  );
  const text = pdf.toString('latin1');
  expect(text).toContain('/URI (https://example.com/blank)');
  const rect = /\/Rect \[([^\]]+)\]/.exec(text)?.[1]?.split(/\s+/).map(Number) ?? [];
  expect((rect[2] ?? 0) - (rect[0] ?? 0)).toBeGreaterThan(0);
});

it('긴 회사 이름의 줄은 서로 겹치지 않는다', async () => {
  const text = vi.spyOn(PDFDocument.prototype, 'text');
  try {
    await renderResumePdf(
      makeResume({
        profile: { name: '이름', headline: '직함', introduction: '소개', skills: ['C#'] },
        experiences: [
          {
            id: 'long',
            data: {
              organization: '기관'.repeat(100),
              role: '개발',
              period: '2020.01 – 현재',
              visible: true,
              highlights: ['업무'],
            },
          },
        ],
        projects: [],
      }),
    );
    const positions = text.mock.calls
      .filter(([value]) => String(value).startsWith('기관'))
      .map(([, , y]) => Number(y));
    expect(positions.length).toBeGreaterThan(1);
    for (let i = 1; i < positions.length; i++) {
      const previous = positions[i - 1] ?? 0;
      const current = positions[i] ?? 0;
      expect(current === 41 || current - previous >= 20).toBe(true);
    }
  } finally {
    text.mockRestore();
  }
});

it('위험 링크와 코드 예시는 원문으로 표시하고 링크 주석을 만들지 않는다', async () => {
  const summary = '[위험](javascript:alert(1)) `[코드](https://example.com/code)`';
  const text = vi.spyOn(PDFDocument.prototype, 'text');
  try {
    const bytes = await renderResumePdf(
      makeResume({
        profile: { name: '이름', headline: '직함', introduction: '소개', skills: ['C#'] },
        experiences: [],
        projects: [{ id: 'test', data: { title: '프로젝트', summary, stack: ['C#'] } }],
      }),
    );
    expect(text.mock.calls.map(([value]) => String(value)).join('')).toContain(summary);
    expect(bytes.toString('latin1')).not.toContain('/URI (javascript:');
    expect(bytes.toString('latin1')).not.toContain('/URI (https://example.com/code)');
  } finally {
    text.mockRestore();
  }
});

it('공개 이력서에서 숨김 표시된 경력을 제거하고 중요도 순서를 적용한다', () => {
  const result = makeResume({
    profile: { name: '가나다', headline: '개발자', introduction: '소개', skills: ['C#'] },
    experiences: [
      {
        id: 'private',
        data: {
          organization: '비공개',
          role: '개발',
          period: '2020.01 – 현재',
          highlights: ['업무'],
          visible: false,
        },
      },
      {
        id: 'public',
        data: {
          organization: '공개',
          role: '개발',
          period: '2021.01 – 현재',
          highlights: ['업무'],
          visible: true,
        },
      },
    ],
    projects: [
      { id: 'less', data: { title: '일반', summary: '요약', stack: ['C#'], priority: 2 } },
      { id: 'first', data: { title: '대표', summary: '요약', stack: ['C#'], priority: 0 } },
    ],
  });
  expect(result.experiences.map(({ id }) => id)).toEqual(['public']);
  expect(result.projects.map(({ id }) => id)).toEqual(['first', 'less']);
});

it('A4 PDF를 생성한다', async () => {
  const data = makeResume({
    profile: { name: '김개발', headline: '개발자', introduction: '소개', skills: ['C#'] },
    experiences: [],
    projects: [],
  });
  const bytes = await renderResumePdf(data);
  expect(bytes.subarray(0, 5).toString()).toBe('%PDF-');
  expect(bytes.length).toBeGreaterThan(1000);
});

it('긴 프로젝트 행을 여러 A4 페이지로 넘기고 링크를 보존한다', async () => {
  const data = makeResume({
    profile: {
      name: '김개발',
      headline: '개발자',
      introduction: '소개',
      skills: ['C#'],
      links: [{ label: '사이트', url: 'https://example.com' }],
    },
    experiences: [],
    projects: [
      {
        id: 'long',
        data: { title: '긴 프로젝트', summary: '긴 설명입니다. '.repeat(500), stack: ['C#'] },
      },
    ],
  });
  const pdf = (await renderResumePdf(data)).toString('latin1');
  expect((pdf.match(/\/Type \/Page\b/g) ?? []).length).toBeGreaterThan(1);
  expect(pdf).toContain('https://example.com');
  expect(pdf).toMatch(/\/MediaBox \[0 0 595\.28 841\.89\]/);
});

it('긴 이름과 직함은 페이지를 넘기며 다음 내용과 겹치지 않는다', async () => {
  const resume = makeResume({
    profile: {
      name: '긴이름'.repeat(500),
      headline: '긴직함'.repeat(500),
      introduction: '소개',
      skills: ['C#'],
    },
    experiences: [],
    projects: [],
  });
  const pdf = (await renderResumePdf(resume)).toString('latin1');
  expect((pdf.match(/\/Type \/Page\b/g) ?? []).length).toBeGreaterThan(2);
});

it('긴 라벨은 한 링크 주석만 만들고 많은 링크의 주석은 페이지 안에 둔다', async () => {
  const links = Array.from({ length: 65 }, (_, i) => ({
    label: i === 0 ? '긴라벨'.repeat(70) : `link-${i}`,
    url: `https://example.com/${i}`,
  }));
  const resume = makeResume({
    profile: { name: '이름', headline: '직함', introduction: '소개', skills: ['C#'], links },
    experiences: [],
    projects: [],
  });
  const pdf = (await renderResumePdf(resume)).toString('latin1');
  expect((pdf.match(/\/URI \(https:\/\/example\.com\/0\)/g) ?? []).length).toBe(1);
  const rectangles = [...pdf.matchAll(/\/Rect \[([^\]]+)\]/g)].map((match) =>
    (match[1] ?? '').trim().split(/\s+/).map(Number),
  );
  expect(rectangles).toHaveLength(links.length + 1);
  for (const [x1, y1, x2, y2] of rectangles) {
    expect(x1).toBeGreaterThanOrEqual(41);
    expect(x2).toBeLessThanOrEqual(554);
    expect(y1).toBeGreaterThanOrEqual(41);
    expect(y2).toBeLessThanOrEqual(801);
  }
});

it('NOR-256 AC-5: 블로그 주소를 추가하며 이미 있으면 중복하지 않는다', async () => {
  const renderedText = vi.spyOn(PDFDocument.prototype, 'text');
  try {
    const withoutBlog = await renderResumePdf(
      makeResume({
        profile: { name: '이름', headline: '직함', introduction: '소개', skills: ['C#'] },
        experiences: [],
        projects: [],
      }),
    );
    expect(withoutBlog.toString('latin1')).toContain('/URI (https://gze1206.net/)');
    expect(renderedText.mock.calls.map(([value]) => String(value))).toContain(
      '블로그: gze1206.net',
    );
    const pdf = await renderResumePdf(
      makeResume({
        profile: {
          name: '이름',
          headline: '직함',
          introduction: '소개',
          skills: ['C#'],
          links: [{ label: '블로그', url: 'https://gze1206.net/' }],
        },
        experiences: [],
        projects: [],
      }),
    );
    expect(pdf.toString('latin1').match(/\/URI \(https:\/\/gze1206\.net\/\)/g) ?? []).toHaveLength(
      1,
    );
  } finally {
    renderedText.mockRestore();
  }
});

it('NOR-256 AC-8: 홈페이지 중복을 제거하고 다른 하위 페이지를 보존한다', async () => {
  const pdf = await renderResumePdf(
    makeResume({
      profile: {
        name: '이름',
        headline: '직함',
        introduction: '소개',
        skills: ['C#'],
        links: [
          { label: '홈', url: 'http://GZE1206.NET/?ref=resume#top' },
          { label: '홈 중복', url: 'https://gze1206.net/' },
          { label: '글', url: 'https://gze1206.net/posts/example' },
        ],
      },
      experiences: [],
      projects: [],
    }),
  );
  const contents = pdf.toString('latin1');
  expect(contents).toContain('/URI (http://GZE1206.NET/?ref=resume#top)');
  expect(contents).not.toContain('/URI (https://gze1206.net/)');
  expect(contents).toContain('/URI (https://gze1206.net/posts/example)');
});

it('NOR-256 AC-9: 잘못된 주소를 무시하고 대문자 메일 스킴에도 메일 아이콘을 그린다', async () => {
  const resume = makeResume({
    profile: {
      name: '이름',
      headline: '직함',
      introduction: '소개',
      skills: ['C#'],
      links: [{ label: '메일', url: 'MAILTO:test@example.com' }],
    },
    experiences: [],
    projects: [],
  });
  resume.profile.links.push({ label: '잘못된 주소', url: 'not a url' });
  resume.profile.links.push({ label: '위험', url: 'javascript:alert(1)' });
  const rect = vi.spyOn(PDFDocument.prototype, 'rect');
  try {
    const pdf = (await renderResumePdf(resume)).toString('latin1');
    expect(pdf).toContain('/URI (MAILTO:test@example.com)');
    expect(pdf).not.toContain('/URI (not a url)');
    expect(pdf).not.toContain('/URI (javascript:');
    expect(rect.mock.calls.some(([, , width, height]) => width === 9 && height === 7)).toBe(true);
  } finally {
    rect.mockRestore();
  }
});

it('NOR-256 AC-6: 같은 섹션의 행 사이 여백에도 세로선을 그린다', async () => {
  const move = vi.spyOn(PDFDocument.prototype, 'moveTo');
  const line = vi.spyOn(PDFDocument.prototype, 'lineTo');
  try {
    await renderResumePdf(
      makeResume({
        profile: {
          name: '이름',
          headline: '직함',
          introduction: '소개',
          skills: ['C#'],
          skillGroups: [{ title: '기술', items: ['하나', '둘'] }],
        },
        experiences: [],
        projects: [],
      }),
    );
    const connected = line.mock.calls.some(([x, y], i) => {
      const order = line.mock.invocationCallOrder[i] ?? 0;
      const previous = move.mock.invocationCallOrder.findLastIndex((n) => n < order);
      const start = move.mock.calls[previous];
      return x === 118 && start?.[0] === 118 && Number(y) - Number(start[1]) === 2;
    });
    expect(connected).toBe(true);
  } finally {
    move.mockRestore();
    line.mockRestore();
  }
});

it('학력을 경력과 분리하되 순서를 유지한다', () => {
  const data = makeResume({
    profile: { name: '이름', headline: '개발자', introduction: '소개', skills: ['C#'] },
    experiences: [
      {
        id: 'school',
        data: {
          organization: '학교',
          role: '학과',
          period: '2016.03 – 2019.02',
          endDate: '2019-02-01',
          highlights: ['학습'],
          visible: true,
          kind: 'education',
        },
      },
    ],
    projects: [],
  });
  expect(data.education.map(({ id }) => id)).toEqual(['school']);
  expect(data.experiences).toHaveLength(0);
});

it('NOR-257 AC-5: PDF 수록 설정을 따르고 공개되지 않은 프로젝트 상세 링크는 출력하지 않는다', async () => {
  const profile = { name: '이름', headline: '개발자', introduction: '소개', skills: ['C#'] };
  const project = (id: string, showInPortfolio: boolean, showInResume: boolean) => ({
    id,
    data: {
      title: id,
      summary: `[상세](https://gze1206.net/en/portfolio/${id}) [외부](https://example.com/${id})`,
      stack: ['C#'],
      showInPortfolio,
      showInResume,
    },
  });
  const resume = makeResume({
    profile,
    experiences: [],
    projects: [
      project('both', true, true),
      project('portfolio', true, false),
      project('resume', false, true),
      project('neither', false, false),
      { id: 'legacy', data: { title: 'legacy', summary: '소개', stack: ['C#'] } },
    ],
  });
  expect(resume.projects.map(({ id }) => id).sort()).toEqual(['both', 'legacy', 'resume']);
  const pdf = (await renderResumePdf(resume)).toString('latin1');
  expect(pdf).toContain('https://gze1206.net/en/portfolio/both');
  expect(pdf).not.toContain('https://gze1206.net/en/portfolio/resume');
  expect(pdf).toContain('https://example.com/resume');
});

it('NOR-257 AC-6: 인코딩된 자사 상세 링크의 PDF 주석만 없애고 표시명과 다른 링크를 보존한다', async () => {
  const hidden = 'https://www.gze1206.net/%65n/%70ortfolio/h%69dden';
  const external = 'https://example.com/portfolio/hidden';
  const visible = 'https://blog.gze1206.net/portfolio/shown';
  const child = 'https://gze1206.net/portfolio/hidden/child';
  const text = vi.spyOn(PDFDocument.prototype, 'text');
  try {
    const pdf = await renderResumePdf(
      makeResume({
        profile: { name: '이름', headline: '직함', introduction: '소개', skills: ['C#'] },
        experiences: [],
        projects: [
          {
            id: 'hidden',
            data: {
              title: 'hidden',
              summary: `[숨김라벨](${hidden}) [외부](${external}) [공개](${visible}) [하위](${child})`,
              stack: ['C#'],
              showInPortfolio: false,
              showInResume: true,
            },
          },
          { id: 'shown', data: { title: 'shown', summary: '소개', stack: ['C#'] } },
        ],
      }),
    );
    const raw = pdf.toString('latin1');
    expect(raw).not.toContain(`/URI (${hidden})`);
    for (const url of [external, visible, child]) expect(raw).toContain(`/URI (${url})`);
    expect(text.mock.calls.map(([value]) => String(value)).join('')).toContain('숨김라벨');
  } finally {
    text.mockRestore();
  }
});

it('NOR-279 AC-4: 링크가 있는 프로젝트에 링크 행과 링크 주석을 그린다', async () => {
  const base = { summary: '소개', stack: ['C#'] };
  const text = vi.spyOn(PDFDocument.prototype, 'text');
  try {
    const bytes = await renderResumePdf(
      makeResume({
        profile: { name: '이름', headline: '직함', introduction: '소개', skills: ['C#'] },
        experiences: [],
        projects: [
          {
            id: 'glitch',
            data: {
              ...base,
              title: '링크있음',
              links: [
                { video: 'https://youtu.be/abc' },
                { play: 'https://noru0806.itch.io/glitch-trick' },
              ],
            },
          },
          { id: 'plain', data: { ...base, title: '링크없음' } },
        ],
      }),
    );
    const drawn = text.mock.calls.map(([value]) => String(value));
    expect(drawn.filter((value) => value === '링크')).toHaveLength(1);
    const row = drawn.find((value) => value.includes('플레이하기'));
    expect(row).toBeDefined();
    expect(row?.indexOf('플레이하기')).toBeLessThan(row?.indexOf('영상') ?? -1);
    const body = bytes.toString('latin1');
    expect(body).toContain(
      '/URI (https://noru0806.itch.io/glitch-trick?utm_source=gze1206.net&utm_medium=resume_pdf&utm_campaign=glitch)',
    );
    expect(body).toContain('/URI (https://youtu.be/abc)');
  } finally {
    text.mockRestore();
  }
});

it('GH-218 AC-6: 게임 링크 주석에만 resume_pdf UTM 을 붙인다', async () => {
  const pdf = (
    await renderResumePdf(
      makeResume({
        profile: { name: '이름', headline: '직함', introduction: '소개', skills: ['C#'] },
        experiences: [],
        projects: [
          {
            id: 'glitch-trick',
            data: {
              title: 'Glitch Trick',
              summary: '[Bezi jam](https://itch.io/jam/bezi-jam-15?x=1#top) 출품작입니다',
              stack: ['C#'],
              links: [
                { play: 'https://noru0806.itch.io/glitch-trick' },
                { repo: 'https://github.com/gze1206/glitch' },
              ],
            },
          },
          {
            id: 'boss-toss',
            data: {
              title: 'Boss Toss',
              summary: '소개',
              stack: ['C#'],
              links: [{ store: 'https://store.steampowered.com/app/5151850/Boss_Toss/' }],
            },
          },
        ],
      }),
    )
  ).toString('latin1');
  const source = 'utm_source=gze1206.net&utm_medium=resume_pdf';
  expect(pdf).toContain(
    `/URI (https://noru0806.itch.io/glitch-trick?${source}&utm_campaign=glitch-trick)`,
  );
  expect(pdf).toContain(
    `/URI (https://itch.io/jam/bezi-jam-15?x=1&${source}&utm_campaign=glitch-trick#top)`,
  );
  expect(pdf).toContain(
    `/URI (https://store.steampowered.com/app/5151850/Boss_Toss/?${source}&utm_campaign=boss-toss)`,
  );
  expect(pdf).toContain('/URI (https://github.com/gze1206/glitch)');
});
