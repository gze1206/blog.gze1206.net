import { portfolioSchema } from '@gze1206/content-contract';
import type { DocumentSummary, PublishState, SiteEntryData } from './api.js';

// 표시 기준이 모두 같을 때만 고유 키로 동률을 푼다.
function compareText(left: string, right: string): number {
  return left.localeCompare(right, 'ko') || (left < right ? -1 : left > right ? 1 : 0);
}

function timestamp(value: string | undefined): number {
  if (!value) return -Infinity;
  const date = Date.parse(value);
  if (!Number.isFinite(date)) return -Infinity;
  if (/^\d{4}-\d{2}-\d{2}$/u.test(value) && new Date(date).toISOString().slice(0, 10) !== value)
    return -Infinity;
  return date;
}

export function sortDocuments(
  documents: readonly DocumentSummary[],
  statuses: Readonly<Record<string, PublishState>>,
): DocumentSummary[] {
  const date = (document: DocumentSummary) => {
    const state = statuses[document.id];
    return timestamp(
      document.kind === 'public-draft' && (state === 'published' || state === 'differs')
        ? document.publishedAt
        : document.updatedAt,
    );
  };
  return [...documents].sort((a, b) => {
    const aDate = date(a);
    const bDate = date(b);
    return (
      (aDate === bDate ? 0 : aDate > bDate ? -1 : 1) ||
      compareText(a.title, b.title) ||
      compareText(a.lang ?? 'ko', b.lang ?? 'ko') ||
      compareText(a.createdAt ?? '', b.createdAt ?? '') ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
    );
  });
}

function title(entry: SiteEntryData): string {
  for (const key of ['name', 'title', 'organization']) {
    const value = entry.data[key];
    if (typeof value === 'string' && value.trim()) return value;
  }
  return '';
}

// 입력 JSON의 키 순서에 영향받지 않는 마지막 동률 기준.
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.entries(value)
      .sort(([a], [b]) => compareText(a, b))
      .map(([key, item]) => `${JSON.stringify(key)}:${canonical(item)}`)
      .join(',')}}`;
  }
  return JSON.stringify(value) ?? '';
}

function siteDate(entry: SiteEntryData): number {
  const { period, endDate } = entry.data;
  if (entry.collection === 'portfolio') {
    if (
      typeof period !== 'string' ||
      !portfolioSchema.safeParse({ title: '', summary: '', stack: ['x'], period }).success
    )
      return -Infinity;
    return Number(period.slice(0, 4)) * 12 + Number(period.slice(5, 7));
  }
  if (entry.collection === 'experience') {
    if (
      endDate === null &&
      typeof period === 'string' &&
      /^\d{4}\.(?:0[1-9]|1[0-2]) – 현재$/u.test(period)
    )
      return Infinity;
    return typeof endDate === 'string' ? timestamp(endDate) : -Infinity;
  }
  return -Infinity;
}

export function sortSiteEntries(entries: readonly SiteEntryData[]): SiteEntryData[] {
  return [...entries].sort((a, b) => {
    const aDate = siteDate(a);
    const bDate = siteDate(b);
    return (
      (aDate === bDate ? 0 : aDate > bDate ? -1 : 1) ||
      (a.collection === 'experience' && b.collection === 'experience' && aDate !== -Infinity
        ? compareText(
            String(b.data.period ?? '').slice(0, 7),
            String(a.data.period ?? '').slice(0, 7),
          )
        : 0) ||
      compareText(title(a), title(b)) ||
      compareText(canonical(a.data), canonical(b.data)) ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
    );
  });
}
