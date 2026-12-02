import {
  experienceSchema,
  portfolioSchema,
  profileSchema,
  sortExperiences,
  sortProjects,
  selectProjects,
} from '@gze1206/content-contract';
import type { z } from 'zod';
import PDFDocument from 'pdfkit';
import { createRequire } from 'node:module';
import { publicPortfolioSummary } from '@gze1206/content-contract/portfolio-summary';
import { portfolioLinkItems } from '@gze1206/content-contract/portfolio-links';
import { withGameLinkUtm } from '@gze1206/content-contract/utm';
import { wrapText } from './wrap.ts';

export interface ResumeSource {
  profile: unknown;
  experiences: readonly { id: string; data: unknown }[];
  projects: readonly { id: string; data: unknown }[];
}

export interface Resume {
  profile: z.output<typeof profileSchema>;
  experiences: { id: string; data: z.output<typeof experienceSchema> }[];
  education: { id: string; data: z.output<typeof experienceSchema> }[];
  projects: { id: string; data: z.output<typeof portfolioSchema> }[];
  portfolioProjectIds: string[];
}

export type ContactIconKind = 'mail' | 'github' | 'solvedac' | 'steam' | 'blog' | 'link';

/** 연락처 주소로 아이콘 종류를 고른다. 서비스마다 다른 아이콘을 쓴다(NOR-259 AC-10). */
export function contactIconKind(url: string): ContactIconKind {
  if (/^mailto:/iu.test(url)) return 'mail';
  try {
    const host = new URL(url).hostname.replace(/^www\./u, '');
    if (host === 'github.com') return 'github';
    if (host === 'solved.ac') return 'solvedac';
    if (host === 'steamcommunity.com' || host === 'steampowered.com') return 'steam';
    if (host === 'gze1206.net') return 'blog';
  } catch {
    /* 알 수 없는 주소는 범용 아이콘이다. */
  }
  return 'link';
}

/** 같은 달에 시작하고 끝난 기간은 한 번만 쓴다. */
function formatPeriod(period: string): string {
  const [from, to] = period.split(' – ');
  return from !== undefined && from === to ? from : period;
}

export function makeResume(source: ResumeSource): Resume {
  const experiences = source.experiences.map(({ id, data }) => ({
    id,
    data: experienceSchema.parse(data),
  }));
  const ordered = sortExperiences(experiences.map((entry) => ({ ...entry, entry }))).map(
    ({ entry }) => entry,
  );
  const projects = source.projects.map(({ id, data }) => ({
    id,
    data: portfolioSchema.parse(data),
  }));
  return {
    profile: profileSchema.parse(source.profile),
    experiences: ordered.filter(({ data }) => data.kind !== 'education'),
    education: ordered.filter(({ data }) => data.kind === 'education'),
    projects: sortProjects(selectProjects(projects, 'resume')),
    portfolioProjectIds: selectProjects(projects, 'portfolio').map(({ id }) => id),
  };
}

/** 공개 범위는 호출자가 정한다. 각 행은 페이지를 넘어도 열을 유지한다. */
export async function renderResumePdf(resume: Resume): Promise<Buffer> {
  const doc = new PDFDocument({
    size: 'A4',
    // 줄 너비를 잴 때 생기는 수많은 부분 문자열이 글꼴 캐시에 쌓이지 않도록 한다.
    fontLayoutCache: false,
    margins: { top: 41, bottom: 41, left: 41, right: 41 },
    info: { Title: '경력기술서' },
  });
  const chunks: Buffer[] = [];
  const completed = new Promise<Buffer>((resolve, reject) => {
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });
  const require = createRequire(import.meta.url);
  doc.registerFont(
    'regular',
    require.resolve('pretendard/dist/public/static/alternative/Pretendard-Regular.ttf'),
  );
  doc.registerFont(
    'bold',
    require.resolve('pretendard/dist/public/static/alternative/Pretendard-Bold.ttf'),
  );
  const left = 41,
    divider = 118,
    content = 140,
    field = 200,
    right = 554,
    bottom = 800;
  const lineHeight = 15;
  let y = 41;
  const rule = (x1: number, y1: number, x2: number, y2: number) =>
    doc
      .save()
      .lineWidth(0.5)
      .strokeColor('#bbbbbb')
      .moveTo(x1, y1)
      .lineTo(x2, y2)
      .stroke()
      .restore();
  const ensure = (height: number) => {
    if (y + height > bottom) {
      doc.addPage();
      y = 41;
    }
  };
  // PDFKit의 무제한 글꼴 캐시 대신 현재 PDF에서 최근 폭 계산만 제한해 재사용한다.
  const widths = new Map<string, number>();
  const measuredWidth = (value: string, size: number, bold: boolean) => {
    // 폭이 없는 문자로 긴 줄이 만들어져도 캐시 키가 계속 커지지 않게 한다.
    if (value.length > 512) return doc.widthOfString(value);
    const key = `${size}:${bold ? 1 : 0}:${value}`;
    const cached = widths.get(key);
    if (cached !== undefined) return cached;
    const result = doc.widthOfString(value);
    if (widths.size >= 2048) {
      const oldest = widths.keys().next().value;
      if (oldest !== undefined) widths.delete(oldest);
    }
    widths.set(key, result);
    return result;
  };
  const lines = (value: string, width: number, size = 10, bold = false): string[] => {
    doc.font(bold ? 'bold' : 'regular').fontSize(size);
    return wrapText(value, width, (text) => measuredWidth(text, size, bold));
  };
  const write = (
    value: string,
    x: number,
    top: number,
    size = 10,
    bold = false,
    color = '#000000',
  ) => {
    doc
      .font(bold ? 'bold' : 'regular')
      .fontSize(size)
      .fillColor(color)
      .text(value, x, top, { lineBreak: false });
  };
  type HeaderLine = {
    text: string;
    x: number;
    y: number;
    size: number;
    bold: boolean;
    href?: string;
    icon?: string;
  };
  const pages: HeaderLine[][] = [[]];
  const used: number[] = [41];
  const addHeader = (page: number, item: HeaderLine, height: number) => {
    (pages[page] ??= []).push(item);
    used[page] = Math.max(used[page] ?? 41, item.y + height);
  };
  let leftPage = 0;
  let leftY = 41;
  const addLeft = (value: string, size: number, bold: boolean, height: number) => {
    for (const text of lines(value, 250, size, bold)) {
      if (leftY + height > bottom) {
        leftPage++;
        leftY = 41;
      }
      addHeader(leftPage, { text, x: left, y: leftY, size, bold }, height);
      leftY += height;
    }
  };
  addLeft(resume.profile.name, 24, true, 29);
  leftY += 8;
  addLeft(resume.profile.headline, 10, false, lineHeight);
  let linkPage = 0;
  let linkY = 41;
  const blogUrl = new URL('https://gze1206.net/');
  const links: typeof resume.profile.links = [];
  let hasHomepage = false;
  for (const link of resume.profile.links) {
    const { url } = link;
    if ([...url].some((char) => char.charCodeAt(0) <= 0x20 || char.charCodeAt(0) === 0x7f))
      continue;
    try {
      const parsed = new URL(url);
      if (!['http:', 'https:', 'mailto:'].includes(parsed.protocol)) continue;
      const homepage =
        ['http:', 'https:'].includes(parsed.protocol) &&
        parsed.hostname === blogUrl.hostname &&
        !parsed.port &&
        !parsed.username &&
        !parsed.password &&
        parsed.pathname === '/';
      if (homepage && hasHomepage) continue;
      if (homepage) hasHomepage = true;
      links.push(link);
    } catch {
      continue;
    }
  }
  if (!hasHomepage) links.push({ label: '블로그', url: blogUrl.href, handle: 'gze1206.net' });
  for (const link of links) {
    const display = link.label.trim() ? link.label : link.url;
    const label = link.handle ? `${display}: ${link.handle}` : display;
    const parts = lines(label, 230);
    let linked = false;
    for (const text of parts) {
      if (linkY + lineHeight > bottom) {
        linkPage++;
        linkY = 41;
      }
      doc.font('regular').fontSize(10);
      const x = right - doc.widthOfString(text);
      const href = !linked && doc.widthOfString(text.trim()) > 0 ? link.url : undefined;
      if (href) linked = true;
      addHeader(
        linkPage,
        { text, x, y: linkY, size: 10, bold: false, ...(href ? { href, icon: link.url } : {}) },
        lineHeight,
      );
      linkY += lineHeight;
    }
  }
  for (const [page, items] of pages.entries()) {
    if (page > 0) doc.addPage();
    for (const item of items) {
      write(item.text, item.x, item.y, item.size, item.bold);
      if (item.href) {
        const ix = item.x - 14;
        const cy = item.y + 5.5;
        const kind = contactIconKind(item.icon ?? '');
        doc.save().strokeColor('#555555').fillColor('#555555').lineWidth(0.8);
        if (kind === 'mail') {
          doc
            .rect(ix, cy - 3.5, 9, 7)
            .moveTo(ix, cy - 3.5)
            .lineTo(ix + 4.5, cy)
            .lineTo(ix + 9, cy - 3.5)
            .stroke();
        } else if (kind === 'github') {
          // 코드 괄호 `<>`
          doc
            .moveTo(ix + 3, cy - 3.5)
            .lineTo(ix, cy)
            .lineTo(ix + 3, cy + 3.5)
            .moveTo(ix + 6, cy - 3.5)
            .lineTo(ix + 9, cy)
            .lineTo(ix + 6, cy + 3.5)
            .stroke();
        } else if (kind === 'solvedac') {
          // 오르는 막대
          doc
            .rect(ix, cy + 1, 2.2, 3)
            .rect(ix + 3.4, cy - 1.5, 2.2, 5.5)
            .rect(ix + 6.8, cy - 4, 2.2, 8)
            .fill();
        } else if (kind === 'steam') {
          // 게임 패드
          doc.roundedRect(ix, cy - 3, 9, 6.5, 2.5).stroke();
          doc
            .moveTo(ix + 2.6, cy - 1.2)
            .lineTo(ix + 2.6, cy + 1.6)
            .moveTo(ix + 1.2, cy + 0.2)
            .lineTo(ix + 4, cy + 0.2)
            .stroke();
          doc.circle(ix + 6.6, cy + 0.2, 0.8).fill();
        } else if (kind === 'blog') {
          // 글 문서
          doc
            .rect(ix + 1, cy - 4, 7, 8)
            .moveTo(ix + 2.8, cy - 1.8)
            .lineTo(ix + 6.2, cy - 1.8)
            .moveTo(ix + 2.8, cy + 0.2)
            .lineTo(ix + 6.2, cy + 0.2)
            .moveTo(ix + 2.8, cy + 2.2)
            .lineTo(ix + 5, cy + 2.2)
            .stroke();
        } else {
          doc
            .circle(ix + 4.5, cy, 4)
            .moveTo(ix + 0.5, cy)
            .lineTo(ix + 8.5, cy)
            .moveTo(ix + 4.5, cy - 4)
            .lineTo(ix + 4.5, cy + 4)
            .stroke();
        }
        doc.restore();
        const width = doc.widthOfString(item.text);
        doc.link(item.x, item.y, width, doc.currentLineHeight(), item.href);
        rule(item.x, item.y + 12, item.x + width, item.y + 12);
      }
    }
  }
  y = Math.max(pages.length === 1 ? 180 : 41, (used.at(-1) ?? 41) + 20);
  let dividerEnd: number | undefined;
  let fieldEnd: number | undefined;
  doc.on('pageAdded', () => {
    dividerEnd = undefined;
    fieldEnd = undefined;
  });
  const section = (label: string) => {
    dividerEnd = undefined;
    fieldEnd = undefined;
    // 섹션 제목과 첫 항목이 서로 다른 페이지에 남지 않도록 공간을 확보한다.
    ensure(100);
    rule(left, y, right, y);
    write(label, left, y + 10, 14, true);
    y += 10;
  };
  const row = (
    value: string,
    options: {
      label?: string;
      size?: number;
      bold?: boolean;
      bullet?: boolean;
      gap?: number;
      parts?: { text: string; href?: string }[];
      color?: string;
    } = {},
  ) => {
    const {
      label,
      size = 10,
      bold = false,
      bullet = false,
      gap = 5,
      parts = [],
      color = '#000000',
    } = options;
    const rowHeight = size >= 14 ? 20 : lineHeight;
    const x = label === undefined ? content : field + 10;
    const textX = x + (bullet ? 10 : 0);
    const body = lines(value, right - textX, size, bold);
    let offset = 0;
    const spans = parts.map((part) => {
      const span = {
        start: offset,
        end: offset + part.text.length,
        href: part.href,
        linked: false,
      };
      offset = span.end;
      return span;
    });
    let searchFrom = 0;
    const positions = body.map((line) => {
      const start = line ? value.indexOf(line, searchFrom) : searchFrom;
      if (start >= 0) searchFrom = start + line.length;
      return start;
    });
    const labels = label === undefined ? [] : lines(label, field - content - 6);
    const count = Math.max(body.length, labels.length);
    let index = 0;
    while (index < count) {
      ensure(rowHeight);
      const remaining = count - index;
      let n = Math.min(remaining, Math.floor((bottom - y) / rowHeight));
      if (remaining > 1 && n === 1) {
        doc.addPage();
        y = 41;
        continue;
      }
      if (remaining - n === 1 && n > 2) n--;
      const height = n * rowHeight;
      if (dividerEnd !== undefined && dividerEnd < y) rule(divider, dividerEnd, divider, y);
      if (label !== undefined && fieldEnd !== undefined && fieldEnd < y)
        rule(field, fieldEnd, field, y);
      rule(divider, y, divider, y + height);
      if (label !== undefined) rule(field, y, field, y + height);
      for (let i = 0; i < n; i++) {
        const fieldLabel = labels[index + i];
        const text = body[index + i];
        if (fieldLabel !== undefined) write(fieldLabel, content, y + i * rowHeight);
        if (text !== undefined) {
          const top = y + i * rowHeight;
          write(text, textX, top, size, bold, color);
          const start = positions[index + i] ?? -1;
          if (start >= 0) {
            for (const span of spans) {
              if (!span.href || span.linked) continue;
              const from = Math.max(span.start, start) - start;
              const to = Math.min(span.end, start + text.length) - start;
              if (from >= to || doc.widthOfString(text.slice(from, to).trim()) <= 0) continue;
              const x = textX + doc.widthOfString(text.slice(0, from));
              const width = doc.widthOfString(text.slice(from, to));
              doc.link(x, top, width, doc.currentLineHeight(), span.href);
              rule(x, top + 12, x + width, top + 12);
              span.linked = true;
            }
          }
        }
      }
      if (bullet && index === 0)
        doc
          .save()
          .fillColor('#000000')
          .circle(x + 3, y + 5, 1.8)
          .fill()
          .restore();
      y += height;
      dividerEnd = y;
      fieldEnd = label === undefined ? undefined : y;
      index += n;
    }
    y += gap;
  };
  const endSection = () => {
    dividerEnd = undefined;
    fieldEnd = undefined;
    y += 12;
  };
  section('자기 소개');
  row(resume.profile.introduction);
  endSection();
  section('보유 기술');
  if (resume.profile.skillGroups?.length) {
    for (const group of resume.profile.skillGroups) {
      row(group.title, { size: 12, bold: true, gap: 3 });
      for (const item of group.items) row(item, { bullet: true, gap: 2 });
      y += 4;
    }
  } else row(resume.profile.skills.join(' · '));
  endSection();
  const history = (label: string, entries: Resume['experiences']) => {
    if (!entries.length) return;
    section(label);
    for (const { data } of entries) {
      ensure(60);
      row(data.organization, { size: 14, bold: true, gap: 2 });
      row(`${data.role} | ${data.period}`, { size: 10, gap: 3, color: '#555555' });
      if (data.stack?.length)
        row(`기술 스택: ${data.stack.join(', ')}`, { size: 10, gap: 3, color: '#555555' });
      for (const highlight of data.highlights) row(highlight, { bullet: true, gap: 2 });
      y += 16;
    }
    endSection();
  };
  history('경력', resume.experiences);
  history('학력', resume.education);
  if (resume.projects.length) {
    section('프로젝트');
    for (const { id, data } of resume.projects) {
      ensure(110);
      row(data.title, { size: 15, bold: true, gap: 6 });
      const utm = { medium: 'resume_pdf', campaign: id } as const;
      const parts = publicPortfolioSummary(data.summary, resume.portfolioProjectIds).map((part) =>
        part.href ? { ...part, href: withGameLinkUtm(part.href, utm) } : part,
      );
      row(parts.map((part) => part.text).join(''), { label: '소개', parts });
      if (data.period) row(formatPeriod(data.period), { label: '진행 기간' });
      if (data.team) row(data.team, { label: '팀' });
      row(data.stack.join(', '), { label: '기술 스택' });
      if (data.role) row(data.role, { label: '역할' });
      if (data.achievement) row(data.achievement, { label: '대표 성과' });
      const linkItems = portfolioLinkItems(data.links, 'ko');
      if (linkItems.length > 0) {
        const linkParts = linkItems.flatMap((item, index) => [
          ...(index > 0 ? [{ text: ' · ' }] : []),
          { text: item.label, href: withGameLinkUtm(item.url, utm) },
        ]);
        row(linkParts.map((part) => part.text).join(''), { label: '링크', parts: linkParts });
      }
      const caseLines = new Set(
        data.cases
          .flatMap((item) => [item.situation, item.task, item.action, item.result])
          .map((text) => text.trim()),
      );
      data.highlights
        .filter((text) => !caseLines.has(text.trim()))
        .forEach((highlight, index) =>
          row(highlight, { label: index === 0 ? '업무 내용' : '', bullet: true, gap: 2 }),
        );
      for (const [index, item] of data.cases.entries()) {
        const gapBefore = index === 0 ? 8 : 14;
        const caseWidth = right - (field + 10);
        const rowsOf = (value: string, size = 10, bold = false) =>
          lines(value, caseWidth, size, bold).length;
        const blockLines =
          rowsOf(item.title, 11, true) +
          rowsOf(item.situation) +
          rowsOf(item.task) +
          rowsOf(item.action) +
          rowsOf(item.result);
        // 사례 블록은 쪽 사이에서 끊지 않는다. 한 쪽에 들어가는 블록은 남은 자리가 모자라면 통째로
        // 다음 쪽으로 보낸다. 한 쪽보다 긴 블록은 나누되, 제목과 상황의 첫 두 줄이 함께 남게 한다.
        const blockHeight = blockLines * lineHeight + 3 + 2 + 2 + 2;
        const fitsOnePage = gapBefore + blockHeight <= bottom - 41;
        const head =
          (rowsOf(item.title, 11, true) + Math.min(rowsOf(item.situation), 2)) * lineHeight + 3;
        const before = y;
        ensure(gapBefore + (fitsOnePage ? blockHeight : head));
        if (y >= before) y += gapBefore;
        row(item.title, { label: `사례 ${index + 1}`, size: 11, bold: true, gap: 3 });
        row(item.situation, { label: '상황', gap: 2 });
        row(item.task, { label: '과제', gap: 2 });
        row(item.action, { label: '행동', gap: 2 });
        row(item.result, { label: '결과', gap: 5 });
      }
      y += 28;
    }
  }
  doc.end();
  return completed;
}
