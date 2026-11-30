import {
  experienceSchema,
  portfolioSchema,
  profileSchema,
  sortExperiences,
  sortProjects,
} from '@gze1206/content-contract';
import type { z } from 'zod';
import PDFDocument from 'pdfkit';
import { createRequire } from 'node:module';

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
}

export function makeResume(source: ResumeSource, audience: 'public' | 'private'): Resume {
  const experiences = source.experiences.map(({ id, data }) => ({
    id,
    data: experienceSchema.parse(data),
  }));
  const sortable = experiences
    .filter(({ data }) => audience === 'private' || data.visible)
    .map((entry) => ({ id: entry.id, data: { ...entry.data, visible: true }, entry }));
  const ordered = sortExperiences(sortable).map(({ entry }) => entry);
  return {
    profile: profileSchema.parse(source.profile),
    experiences: ordered.filter(({ data }) => data.kind !== 'education'),
    education: ordered.filter(({ data }) => data.kind === 'education'),
    projects: sortProjects(
      source.projects.map(({ id, data }) => ({ id, data: portfolioSchema.parse(data) })),
    ),
  };
}

/** A4 파일을 메모리에서 생성한다. 입력은 호출자가 선택한 공개 범위만 포함한다. */
export async function renderResumePdf(resume: Resume): Promise<Buffer> {
  const doc = new PDFDocument({
    size: 'A4',
    margins: { top: 48, bottom: 48, left: 160, right: 48 },
    info: { Title: '경력기술서' },
  });
  const chunks: Buffer[] = [];
  const completed = new Promise<Buffer>((resolve, reject) => {
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });
  const require = createRequire(import.meta.url);
  doc.font(require.resolve('pretendard/dist/public/static/alternative/Pretendard-Regular.ttf'));
  doc.fontSize(22).text(resume.profile.name, 48, 48, { width: 499 });
  doc.fontSize(10).text(resume.profile.headline, 48, doc.y + 5, { width: 499 });
  for (const link of resume.profile.links) {
    doc.fillColor('#315c91').text(link.label, 48, doc.y + 3, { link: link.url, width: 499 });
  }
  doc.fillColor('#111111');
  const section = (label: string, render: () => void) => {
    if (doc.y > 700) doc.addPage();
    const y = doc.y + 18;
    doc.moveTo(48, y).lineTo(547, y).lineWidth(0.5).strokeColor('#bbbbbb').stroke();
    doc.fontSize(10).text(label, 48, y + 10, { width: 100 });
    doc.y = y + 10;
    render();
    doc.y += 8;
  };
  const text = (value: string) =>
    doc.fontSize(10).text(value, 160, doc.y, { width: 387, lineGap: 3 });
  section('자기소개', () => text(resume.profile.introduction));
  section('기술', () => text(resume.profile.skills.join(' · ')));
  section('경력', () => {
    for (const { data } of resume.experiences) {
      text(`${data.organization} | ${data.role} | ${data.period}`);
      for (const line of data.highlights) text(`• ${line}`);
      doc.y += 6;
    }
  });
  if (resume.education.length > 0)
    section('학력', () => {
      for (const { data } of resume.education) {
        text(`${data.organization} | ${data.role} | ${data.period}`);
        for (const line of data.highlights) text(`• ${line}`);
      }
    });
  section('프로젝트', () => {
    for (const { data } of resume.projects) {
      text(`${data.title} | ${data.period ?? ''}`);
      text(data.summary);
      if (data.role) text(`역할: ${data.role}`);
      text(`환경/언어: ${data.stack.join(', ')}`);
      for (const line of data.highlights) text(`• ${line}`);
      for (const item of data.cases) text(`${item.title}: ${item.result}`);
      doc.y += 6;
    }
  });
  doc.end();
  return completed;
}
