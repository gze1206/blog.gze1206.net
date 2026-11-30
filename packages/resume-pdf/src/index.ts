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
import { portfolioSummary } from '@gze1206/content-contract/portfolio-summary';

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
    const result: string[] = [];
    for (const paragraph of value.split('\n')) {
      let line = '';
      for (const character of paragraph) {
        if (line && measuredWidth(line + character, size, bold) > width) {
          result.push(line.trimEnd());
          line = character.trimStart();
        } else line += character;
      }
      result.push(line);
    }
    return result;
  };
  const write = (value: string, x: number, top: number, size = 10, bold = false) => {
    doc
      .font(bold ? 'bold' : 'regular')
      .fontSize(size)
      .fillColor('#000000')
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
        const iy = item.y + 5;
        doc.save().strokeColor('#555555').lineWidth(0.8);
        if (item.icon && /^mailto:/i.test(item.icon)) {
          doc
            .rect(ix, iy - 3, 9, 7)
            .moveTo(ix, iy - 3)
            .lineTo(ix + 4.5, iy)
            .lineTo(ix + 9, iy - 3)
            .stroke();
        } else {
          doc
            .circle(ix + 4.5, iy, 4)
            .moveTo(ix + 0.5, iy)
            .lineTo(ix + 8.5, iy)
            .moveTo(ix + 4.5, iy - 4)
            .lineTo(ix + 4.5, iy + 4)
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
    } = {},
  ) => {
    const { label, size = 10, bold = false, bullet = false, gap = 5, parts = [] } = options;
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
          write(text, textX, top, size, bold);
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
      ensure(45);
      row(data.organization, { size: 14, bold: true, gap: 2 });
      row(`${data.role} | ${data.period}`, { size: 10, gap: 3 });
      for (const highlight of data.highlights) row(highlight, { bullet: true, gap: 2 });
      y += 8;
    }
    endSection();
  };
  history('경력', resume.experiences);
  history('학력', resume.education);
  if (resume.projects.length) {
    section('프로젝트');
    for (const { data } of resume.projects) {
      ensure(60);
      row(data.title, { size: 12, bold: true, gap: 5 });
      const parts = portfolioSummary(data.summary).map((part) => {
        if (!part.href) return part;
        const url = new URL(part.href);
        const match =
          url.hostname === 'gze1206.net' &&
          /^\/(?:en\/)?portfolio\/([^/]+)\/?$/u.exec(url.pathname);
        if (match && !resume.portfolioProjectIds.includes(match[1] ?? ''))
          return { text: part.text };
        return part;
      });
      row(parts.map((part) => part.text).join(''), { label: '소개', parts });
      if (data.period) row(data.period, { label: '진행 기간' });
      row(data.stack.join(', '), { label: '기술 스택' });
      if (data.role) row(data.role, { label: '역할' });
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
      for (const item of data.cases) {
        ensure(75);
        row(item.title, { size: 12, bold: true, gap: 3 });
        row(item.situation, { label: '상황', gap: 2 });
        row(item.task, { label: '과제', gap: 2 });
        row(item.action, { label: '행동', gap: 2 });
        row(item.result, { label: '결과', gap: 5 });
      }
      y += 12;
    }
  }
  doc.end();
  return completed;
}
