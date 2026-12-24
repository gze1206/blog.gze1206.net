import { describe, expect, it, vi } from 'vitest';
import PDFDocument from 'pdfkit';
import { contactIconKind, makeResume, renderResumePdf } from './index.ts';

interface Drawn {
  text: string;
  y: number;
  size: number;
}

/** 그린 글자와 쪽 경계를 순서대로 모은다. 경계는 `{ page: true }` 로 남는다. */
async function render(
  projects: unknown[],
  experiences: unknown[] = [],
): Promise<(Drawn | { page: true })[]> {
  const events: (Drawn | { page: true })[] = [];
  const originalText = PDFDocument.prototype.text;
  const originalAddPage = PDFDocument.prototype.addPage;
  const text = vi.spyOn(PDFDocument.prototype, 'text');
  const addPage = vi.spyOn(PDFDocument.prototype, 'addPage');
  text.mockImplementation(function (
    this: InstanceType<typeof PDFDocument> & { _fontSize: number },
    value: unknown,
    ...rest: unknown[]
  ) {
    const y = typeof rest[1] === 'number' ? rest[1] : 0;
    events.push({ text: String(value), y, size: this._fontSize });
    return originalText.call(this, value as string, ...(rest as [number, number]));
  } as never);
  addPage.mockImplementation(function (this: InstanceType<typeof PDFDocument>) {
    events.push({ page: true });
    return originalAddPage.call(this);
  } as never);
  try {
    await renderResumePdf(
      makeResume({
        profile: { name: '이름', headline: '직함', introduction: '소개', skills: ['C#'] },
        experiences: experiences.map((data, index) => ({ id: `e${index}`, data })),
        projects: projects.map((data, index) => ({ id: `p${index}`, data })),
      }),
    );
  } finally {
    text.mockRestore();
    addPage.mockRestore();
  }
  return events;
}

const drawn = (events: (Drawn | { page: true })[]): Drawn[] =>
  events.filter((event): event is Drawn => 'text' in event);

const project = (title: string, caseCount: number, long = false) => ({
  title,
  summary: '소개',
  stack: ['C#'],
  cases: Array.from({ length: caseCount }, (_, index) => ({
    title: `${title} 사례제목${index}`,
    situation: long ? '상황 '.repeat(120) : `${title}상황${index}`,
    task: `${title}과제${index}`,
    action: `${title}행동${index}`,
    result: `${title}결과${index}`,
  })),
});

describe('NOR-259 경력기술서 위계', () => {
  it('NOR-259 AC-9: 프로젝트명은 사례 제목보다 크고 사례는 라벨로 종속되며 프로젝트 간격이 더 넓다', async () => {
    const lines = drawn(await render([project('알파', 2), project('베타', 1)]));
    const find = (value: string) => {
      const line = lines.find((entry) => entry.text === value);
      if (!line) throw new Error(`missing ${value}`);
      return line;
    };
    const projectTitle = find('알파');
    const caseTitle = find('알파 사례제목0');
    expect(projectTitle.size).toBeGreaterThan(caseTitle.size);
    expect(lines.some((entry) => entry.text === '사례 1')).toBe(true);
    expect(lines.some((entry) => entry.text === '사례 2')).toBe(true);
    const betweenCases = find('알파 사례제목1').y - find('알파결과0').y;
    const betweenProjects = find('베타').y - find('알파결과1').y;
    expect(betweenProjects).toBeGreaterThan(betweenCases);
  });

  it('NOR-259 AC-9: 새 필드(팀·대표 성과)를 라벨 행으로 출력한다', async () => {
    const lines = drawn(
      await render([{ ...project('알파', 1), team: '1인 개발', achievement: '성과 한 줄' }]),
    );
    const texts = lines.map((entry) => entry.text);
    expect(texts).not.toContain('팀 형태');
    expect(texts).toEqual(expect.arrayContaining(['팀', '1인 개발', '대표 성과', '성과 한 줄']));
  });

  it('NOR-259 AC-10: 연락처 아이콘은 서비스마다 다르다', () => {
    const kinds = [
      'https://github.com/x',
      'https://solved.ac/x',
      'https://steamcommunity.com/id/x/',
      'https://gze1206.net/',
      'mailto:a@b.c',
      'https://example.com/',
    ].map(contactIconKind);
    expect(new Set(kinds).size).toBe(6);
    expect(contactIconKind('MAILTO:a@b.c')).toBe(contactIconKind('mailto:a@b.c'));
  });

  it('NOR-259 AC-11: 사례 제목이 쪽 끝에 홀로 남지 않는다', async () => {
    const events = await render([project('알파', 12, true), project('베타', 12, true)]);
    expect(events.filter((event) => 'page' in event).length).toBeGreaterThan(3);
    events.forEach((event, index) => {
      if (!('text' in event) || !/사례제목\d+$/u.test(event.text)) return;
      const next = events[index + 1];
      expect(next && 'page' in next, `${event.text} 뒤에서 쪽이 바뀜`).toBeFalsy();
    });
  });

  it('NOR-277 AC-3: 팀 행의 라벨은 "팀" 이다', async () => {
    const lines = drawn(await render([{ ...project('알파', 1), team: '게임로직3팀' }]));
    const index = lines.findIndex((entry) => entry.text === '게임로직3팀');
    expect(lines[index - 1]?.text).toBe('팀');
  });

  it('NOR-277 AC-8: 한 쪽에 들어가는 사례 블록은 쪽 경계를 넘지 않는다', async () => {
    const events = await render([project('알파', 14), project('베타', 14)]);
    expect(events.filter((event) => 'page' in event).length).toBeGreaterThan(2);
    for (const name of ['알파', '베타']) {
      for (let index = 0; index < 14; index++) {
        const from = events.findIndex(
          (event) => 'text' in event && event.text === `${name} 사례제목${index}`,
        );
        const to = events.findIndex(
          (event) => 'text' in event && event.text === `${name}결과${index}`,
        );
        expect(from).toBeGreaterThanOrEqual(0);
        const between = events.slice(from, to + 1).filter((event) => 'page' in event);
        expect(between, `${name} 사례 ${index + 1} 이 쪽 중간에서 끊김`).toHaveLength(0);
      }
    }
  });

  it('NOR-277 AC-9: 한 쪽보다 긴 사례 블록도 제목과 첫 줄이 함께 남는다', async () => {
    for (let filler = 0; filler <= 9; filler++) {
      const events = await render([
        project('알파', filler),
        {
          ...project('베타', 1),
          cases: project('베타', 1).cases.map((item) => ({
            ...item,
            situation: '상황 '.repeat(1500),
          })),
        },
      ]);
      const title = events.findIndex((event) => 'text' in event && event.text === '베타 사례제목0');
      expect(title).toBeGreaterThanOrEqual(0);
      const first = events.findIndex(
        (event, index) => index > title && 'text' in event && event.text.startsWith('상황 상황'),
      );
      const between = events.slice(title, first + 1).filter((event) => 'page' in event);
      expect(between, `알파 사례 ${filler}개 뒤에서 제목과 첫 줄이 갈라짐`).toHaveLength(0);
    }
  }, 20_000);
});
