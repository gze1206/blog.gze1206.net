export interface TemplateSummary {
  readonly id: string;
  readonly title: string;
  readonly kind: string;
  readonly publicEligible: boolean;
}

import type { BookLookupFailureReason } from '../core/books/metadata.js';
import type { BookExcerpt, ReadingMemo } from '../core/document/document.js';
import type { ScheduleEvent, ScheduleEventDraft } from '../core/schedule/event.js';
import type { Occurrence } from '../core/schedule/recurrence.js';
import type { ScheduleScope } from '../core/schedule/scope.js';

export type { BookExcerpt, ReadingMemo };

/** 책에 딸린 목록 두 가지. 담기는 것은 다르지만 다루는 법은 같다. */
export type BookListName = 'excerpts' | 'memos';

export interface DocumentSummary {
  readonly id: string;
  readonly label: string;
  readonly title: string;
  readonly kind: string;
  readonly updatedAt: string;
  readonly createdAt?: string;
  readonly publishedAt?: string;
  readonly lang?: string;
  /** 책의 표지 경로(작업 공간 기준). `bookCoverUrl` 로 주소를 만든다. */
  readonly cover?: string;
  readonly category?: string;
  readonly series?: string;
  readonly seriesOrder?: number;
}

/**
 * 표지 파일을 내려받을 주소.
 *
 * 작업 공간의 파일은 브라우저가 바로 열 수 없으므로 서버를 거친다. `assets/books/` 안의
 * 파일만 나간다 — 목록에 표지를 보이자고 작업 공간 전체를 열어 줄 수는 없다.
 */
export function bookCoverUrl(cover: string): string | null {
  const name = cover.startsWith('assets/books/') ? cover.slice('assets/books/'.length) : null;
  return name === null || name.includes('/')
    ? null
    : `/api/books/cover/${encodeURIComponent(name)}`;
}

export interface DocumentEntry extends DocumentSummary {
  readonly source: string;
  /** 책에서 옮겨 적은 구절. 서버가 풀어서 보낸다. */
  readonly excerpts?: readonly BookExcerpt[];
  /** 읽으면서 남긴 메모. */
  readonly memos?: readonly ReadingMemo[];
  /** 폼이 다루는 책 필드. 브라우저는 frontmatter 를 파싱하지 않는다. */
  readonly book?: BookUpdate;
}

export type BulletType = 'memo' | 'note' | 'event' | 'task';
export type BulletStatus = 'open' | 'completed' | 'cancelled';

export interface Bullet {
  readonly id: string;
  readonly type: BulletType;
  readonly status: BulletStatus;
  readonly text: string;
  readonly migratedFrom?: string;
}

export interface ReviewBullet extends Bullet {
  readonly date: string;
}

export type ReviewKind = 'weekly-review' | 'monthly-review';

export interface ReviewSuggestion {
  readonly kind: ReviewKind;
  readonly period: string;
  readonly endedOn: string;
}

export interface ReviewContext {
  readonly today: string;
  readonly suggestion: ReviewSuggestion | null;
}

export interface BulletReference {
  readonly date: string;
  readonly id: string;
}

export interface PublishReviewData {
  readonly reviewId: string;
  readonly branch: string;
  readonly targetPath: string;
  readonly metadata: {
    readonly title: string;
    readonly description: string;
    readonly slug: string;
    readonly category: string;
    readonly tags: readonly string[];
    readonly series?: string;
    readonly seriesOrder?: number;
    readonly publishedAt: string;
    readonly updatedAt: string;
    readonly draft: boolean;
  };
  readonly assets: readonly string[];
  readonly quotes?: readonly {
    readonly book: string;
    readonly excerpt: string;
    readonly length: number;
    readonly bookPublicTotal: number;
  }[];
  readonly warnings?: readonly string[];
  readonly diff: string;
}

export interface PublishResult {
  readonly outboxRef: string;
  readonly exportRef: string;
  readonly exportFormat: 'bundle' | 'format-patch';
  readonly baseSha: string;
  readonly branch: string;
  readonly commit: string;
  readonly targetPath: string;
}

export interface PublicAssetCandidate {
  readonly id: string;
  readonly reference: string;
  readonly size: number;
}

export async function listTemplates(): Promise<TemplateSummary[]> {
  return request('/api/documents/templates');
}

/** 목록을 만들다 읽지 못한 파일 (NOR-190). */
export interface DocumentProblem {
  readonly relativePath: string;
  readonly message: string;
}

export interface DocumentList {
  readonly documents: DocumentSummary[];
  readonly problems: DocumentProblem[];
}

export async function listDocuments(): Promise<DocumentList> {
  return request('/api/documents');
}

export async function readDocument(id: string): Promise<DocumentEntry> {
  return request(`/api/documents/${encodeURIComponent(id)}`);
}

/** 한국어 공개 초안의 영어판 초안을 만든다(NOR-252). */
export async function createTranslation(id: string): Promise<DocumentEntry> {
  return request(`/api/documents/${encodeURIComponent(id)}/translation`, { method: 'POST' });
}

export async function createDocument(input: {
  readonly templateId: string;
  readonly title: string;
  readonly period?: string;
}): Promise<DocumentEntry> {
  return request('/api/documents', { method: 'POST', body: JSON.stringify(input) });
}

export async function saveDocument(id: string, source: string): Promise<DocumentEntry> {
  return request(`/api/documents/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: JSON.stringify({ source }),
  });
}

export async function readDay(
  date: string,
): Promise<{ readonly date: string; readonly bullets: Bullet[] }> {
  return request(`/api/days/${date}`);
}

export async function captureBullet(
  date: string,
  input: { readonly type: BulletType; readonly text: string },
): Promise<Bullet> {
  return request(`/api/days/${date}/bullets`, { method: 'POST', body: JSON.stringify(input) });
}

export async function reviewBullets(before: string): Promise<{ readonly bullets: ReviewBullet[] }> {
  return request(`/api/bullets/review?before=${encodeURIComponent(before)}`);
}

export async function changeBullet(
  date: string,
  id: string,
  action: 'complete' | 'cancel' | 'reopen' | 'cycle-type',
): Promise<Bullet> {
  return request(`/api/days/${date}/bullets/${id}`, {
    method: 'PATCH',
    body: JSON.stringify({ action }),
  });
}

export async function migrateReviewBullet(input: {
  readonly sourceId: string;
  readonly sourceDate: string;
  readonly targetDate: string;
  readonly mode: 'quick' | 'intentional';
  readonly confirmation?: string;
}): Promise<Bullet> {
  return request(`/api/bullets/${input.sourceId}/migrate`, {
    method: 'POST',
    body: JSON.stringify({
      sourceDate: input.sourceDate,
      targetDate: input.targetDate,
      mode: input.mode,
      ...(input.confirmation === undefined ? {} : { confirmation: input.confirmation }),
    }),
  });
}

export async function loadReviewContext(skipped: readonly string[]): Promise<ReviewContext> {
  const query = new URLSearchParams();
  for (const period of skipped) query.append('skipped', period);
  const suffix = query.size > 0 ? `?${query.toString()}` : '';
  return request(`/api/reviews/suggestion${suffix}`);
}

export async function createReview(input: {
  readonly kind: ReviewKind;
  readonly period: string;
  readonly title?: string;
  readonly bulletReferences?: readonly BulletReference[];
}): Promise<DocumentEntry> {
  return request('/api/reviews', { method: 'POST', body: JSON.stringify(input) });
}

export async function listPublishAssets(id: string): Promise<PublicAssetCandidate[]> {
  return request(`/api/publish/assets/${encodeURIComponent(id)}`);
}

export async function reviewPublish(
  id: string,
  assetIds: readonly string[],
): Promise<PublishReviewData> {
  return request('/api/publish/review', {
    method: 'POST',
    body: JSON.stringify({ id, assetIds }),
  });
}

export async function confirmPublish(
  id: string,
  reviewId: string,
  assetIds: readonly string[],
): Promise<PublishResult> {
  return request('/api/publish/confirm', {
    method: 'POST',
    body: JSON.stringify({ id, assetIds, confirmPublish: true, reviewId }),
  });
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const options: RequestInit = init?.body
    ? { ...init, headers: { 'content-type': 'application/json' } }
    : { ...init };
  const response = await fetch(url, options);
  if (!response.ok) {
    const payload = (await response.json().catch(() => null)) as {
      error?: { message?: string; issues?: readonly { path: string; message: string }[] };
    } | null;
    const message = payload?.error?.message ?? `Request failed (${response.status})`;
    // 필드별 오류(NOR-208)는 어느 칸이 문제인지 함께 보인다.
    const issues = payload?.error?.issues
      ?.map((issue) => (issue.path ? `${issue.path}: ${issue.message}` : issue.message))
      .join(', ');
    throw new Error(issues ? `${message} (${issues})` : message);
  }
  // 본문 없는 성공(지우기 등)은 값 없이 끝낸다.
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

/** 가져올 수 있는 블로그 글 하나 (NOR-187). */
export interface ImportablePost {
  readonly repoPath: string;
  readonly slug: string;
  readonly title: string;
  readonly draft: boolean;
  readonly updatedAt: string;
  /** 작업 공간에서 이미 그 slug 를 쓰고 있는 문서의 경로. 없으면 `null`. */
  readonly conflictsWith: string | null;
}

export type ImportResolution = 'rename' | 'overwrite' | 'skip' | 'cancel';

export interface ImportSelectionInput {
  readonly repoPath: string;
  readonly resolution?: ImportResolution;
  readonly slug?: string;
}

export async function listImportablePosts(): Promise<{
  readonly commit: string;
  readonly posts: ImportablePost[];
}> {
  return request('/api/import/posts');
}

export async function importPosts(selections: readonly ImportSelectionInput[]): Promise<{
  readonly cancelled: boolean;
  readonly imported: string[];
  readonly skipped: { readonly repoPath: string; readonly reason: string }[];
}> {
  return request('/api/import', { method: 'POST', body: JSON.stringify({ selections }) });
}

/** 책 서지정보 조회 결과 (NOR-189). */
export interface BookMetadata {
  readonly title: string;
  readonly authors: readonly string[];
  readonly translators?: readonly string[];
  readonly publisher?: string;
  readonly publishedYear?: number;
  readonly isbn13?: string;
  readonly coverUrl?: string;
  readonly source: string;
}

export interface BookInput {
  readonly title: string;
  readonly authors: string[];
  readonly status: 'reading' | 'finished' | 'abandoned' | 'want';
  readonly format: 'ebook' | 'paper' | 'audio';
  readonly source: 'library' | 'purchase' | 'subscription' | 'borrowed';
  readonly isbn13?: string;
  readonly publisher?: string;
  readonly publishedYear?: number;
  readonly coverUrl?: string;
  /** 이미 올려 둔 표지 경로. 있으면 `coverUrl` 보다 앞선다. */
  readonly cover?: string;
  readonly coverSource?: string;
  readonly startedAt?: string;
  readonly notes?: string;
}

/** 조회 응답 (GH-243). `found`·`metadata` 는 이전 화면과 호환되도록 남긴다. */
export interface BookLookupResponse {
  readonly status: 'found' | 'not_found' | 'not_found_partial' | 'unconfigured' | 'failed';
  readonly reason?: BookLookupFailureReason;
  readonly found: boolean;
  readonly metadata: BookMetadata | null;
}

export async function lookupBook(isbn: string): Promise<BookLookupResponse> {
  return request(`/api/books/lookup?isbn=${encodeURIComponent(isbn)}`);
}

/**
 * 표지 파일을 올린다.
 *
 * 국내서는 조회로 표지를 못 구하는 일이 흔해서, 직접 올리는 쪽이 오히려 주된 경로다.
 */
export async function uploadBookCover(
  key: string,
  file: File,
): Promise<{ readonly cover: string }> {
  const response = await fetch(`/api/books/cover?key=${encodeURIComponent(key)}`, {
    method: 'POST',
    headers: { 'content-type': file.type },
    body: file,
  });
  const payload = (await response.json().catch(() => null)) as {
    cover?: string;
    error?: { message?: string };
  } | null;
  if (!response.ok || payload?.cover === undefined) {
    throw new Error(payload?.error?.message ?? '표지를 올리지 못했습니다.');
  }
  return { cover: payload.cover };
}

/** 화면이 고칠 수 있는 책 필드 전부. 빠진 것은 "그대로"가 아니라 "비움"이다. */
export interface BookUpdate {
  readonly title: string;
  readonly authors: string[];
  readonly status: BookInput['status'];
  readonly format: BookInput['format'];
  readonly source: BookInput['source'];
  readonly visible: boolean;
  readonly content: string;
  readonly translators?: string[];
  readonly publisher?: string;
  readonly publishedYear?: number;
  readonly isbn13?: string;
  readonly coverSource?: string;
  readonly startedAt?: string;
  readonly finishedAt?: string;
  readonly rating?: number;
  readonly tags?: string[];
  readonly oneLiner?: string;
  readonly relatedPost?: string;
}

/** 표지만 바꾼다 (NOR-204). 올려 둔 파일, 조회한 주소, 지우기 중 하나. */
export type BookCoverChange =
  | { readonly cover: string; readonly coverSource?: string }
  | { readonly coverUrl: string; readonly coverSource?: string }
  | { readonly remove: true };

export async function changeBookCover(documentId: string, change: BookCoverChange): Promise<void> {
  await request(`/api/books/${documentId}/cover`, { method: 'PUT', body: JSON.stringify(change) });
}

export async function updateBook(documentId: string, update: BookUpdate): Promise<void> {
  await request(`/api/books/${documentId}`, { method: 'PUT', body: JSON.stringify(update) });
}

/**
 * 구절 하나 또는 메모 하나. `memo` 는 구절에만 있다.
 *
 * 없는 값을 `undefined` 로도 받는다 — 서버가 보낸 항목을 그대로 폼에 넣을 수 있어야 한다.
 */
export interface BookListItem {
  readonly text: string;
  readonly id?: string | undefined;
  readonly public?: boolean | undefined;
  readonly page?: number | undefined;
  readonly memo?: string | undefined;
}

/**
 * 목록에 한 줄 더한다. 문서 전체를 다시 쓰지 않는다 — 읽다가 남기는 일은 자주 있고,
 * 그때마다 본문을 통째로 보내면 편집기에서 쓰던 독서 노트를 덮어쓴다.
 */
export async function addBookListItem(
  documentId: string,
  list: BookListName,
  item: BookListItem,
): Promise<void> {
  await request(`/api/books/${documentId}/${list}`, { method: 'POST', body: JSON.stringify(item) });
}

export async function updateBookListItem(
  documentId: string,
  list: BookListName,
  index: number,
  item: BookListItem,
): Promise<void> {
  await request(`/api/books/${documentId}/${list}/${index}`, {
    method: 'PUT',
    body: JSON.stringify(item),
  });
}

export async function deleteBookListItem(
  documentId: string,
  list: BookListName,
  index: number,
): Promise<void> {
  await request(`/api/books/${documentId}/${list}/${index}`, { method: 'DELETE' });
}

export async function createBook(input: BookInput): Promise<{ readonly relativePath: string }> {
  return request('/api/books', { method: 'POST', body: JSON.stringify(input) });
}

export interface BookPublishReviewData {
  readonly warnings?: readonly string[];
  readonly reviewId: string;
  readonly kind: 'write' | 'delete' | 'noop';
  readonly targetPath: string;
  readonly diff: string;
}
export async function reviewBook(id: string): Promise<BookPublishReviewData> {
  return request(`/api/publish/books/${encodeURIComponent(id)}/review`, { method: 'POST' });
}
export async function confirmBook(id: string, reviewId: string): Promise<PublishResult> {
  return request(`/api/publish/books/${encodeURIComponent(id)}/confirm`, {
    method: 'POST',
    body: JSON.stringify({ confirmPublish: true, reviewId }),
  });
}

/** 휴지통의 문서 하나 (NOR-205). */
export interface TrashItem {
  readonly id: string;
  readonly relativePath: string;
  readonly title: string;
  readonly deletedAt: string;
}

/** 문서를 휴지통으로 옮긴다. 바로 지우지 않는다. */
export async function deleteDocument(id: string): Promise<void> {
  await request(`/api/documents/${id}`, { method: 'DELETE' });
}

export async function listTrash(): Promise<readonly TrashItem[]> {
  return (await request<{ items: TrashItem[] }>('/api/trash')).items;
}

export async function restoreTrash(id: string): Promise<void> {
  await request(`/api/trash/${encodeURIComponent(id)}/restore`, { method: 'POST' });
}

export async function purgeTrash(id: string): Promise<void> {
  await request(`/api/trash/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

/** 문서 미리보기 (NOR-206). 저장하지 않은 원본을 보낸다. */
export async function previewDocument(
  source: string,
): Promise<{ readonly html: string; readonly warnings: readonly string[] }> {
  return request('/api/preview', { method: 'POST', body: JSON.stringify({ source }) });
}

/** 사이트 콘텐츠(NOR-208). 원본은 공개 저장소 main 의 JSON 이다. */
export type SiteCollection = 'profile' | 'experience' | 'portfolio' | 'series';
export interface SiteEntryData {
  readonly collection: SiteCollection;
  readonly id: string;
  readonly data: Readonly<Record<string, unknown>>;
  /** main 원본의 해시. 검토할 때 그대로 돌려보내 그 사이 바뀌었는지 가린다. */
  readonly hash?: string;
}
export type SiteChangeInput = (
  | {
      readonly collection: SiteCollection;
      readonly id: string;
      readonly data: object;
      /** 이름을 바꿀 때 옛 id(NOR-220). */
      readonly renameFrom?: string;
    }
  | { readonly collection: SiteCollection; readonly id: string; readonly delete: true }
) & { readonly baseHash: string | null };
export interface SiteReviewData {
  readonly warnings?: readonly string[];
  readonly reviewId: string;
  readonly kind: 'write' | 'delete' | 'noop';
  readonly targetPath: string;
  readonly diff: string;
}
export async function listSite(): Promise<{
  readonly seriesActivity?: Readonly<Record<string, string>>;
  readonly entries: readonly SiteEntryData[];
  readonly problems: readonly { readonly path: string; readonly message: string }[];
}> {
  return request('/api/site');
}
export async function reviewSite(change: SiteChangeInput): Promise<SiteReviewData> {
  return request('/api/site/review', { method: 'POST', body: JSON.stringify(change) });
}
export async function confirmSite(
  change: SiteChangeInput,
  reviewId: string,
): Promise<PublishResult> {
  return request('/api/site/confirm', {
    method: 'POST',
    body: JSON.stringify({ ...change, confirmPublish: true, reviewId }),
  });
}

/** 공개 초안의 발행 상태(NOR-209). */
export type PublishState = 'published' | 'differs' | 'unpublished' | 'invalid' | 'draft';
export interface PublishStatusData {
  readonly documents: readonly {
    readonly documentId: string;
    readonly slug: string | null;
    readonly status: PublishState;
  }[];
  readonly blogOnly: readonly {
    readonly slug: string;
    readonly title: string;
    readonly repoPath: string;
  }[];
}
export async function loadPublishStatus(): Promise<PublishStatusData> {
  return request('/api/publish/status');
}

/** 확정한 발행이 어디까지 왔는지 (NOR-228). */
export type ProgressStage =
  'queued' | 'relayed' | 'checking' | 'merged' | 'failed' | 'closed' | 'rejected' | 'stale';

export interface PublishProgressItem {
  readonly ref: string;
  readonly stage: ProgressStage;
  readonly branch?: string;
  readonly reason?: string;
  readonly pull?: { readonly number: number; readonly url: string };
}

export async function loadPublishProgress(
  refs: readonly string[],
): Promise<readonly PublishProgressItem[]> {
  const query = refs.map((ref) => `ref=${encodeURIComponent(ref)}`).join('&');
  const body = await request<{ progress: readonly PublishProgressItem[] }>(
    `/api/publish/progress?${query}`,
  );
  return body.progress;
}

/** 포트폴리오 이미지를 올린다(NOR-219). 블로그에서 쓸 경로와 크기를 돌려받는다. */
export async function uploadSiteImage(
  file: File,
): Promise<{ readonly src: string; readonly width: number; readonly height: number }> {
  const response = await fetch(`/api/site/images?name=${encodeURIComponent(file.name)}`, {
    method: 'POST',
    headers: { 'content-type': file.type || 'application/octet-stream' },
    body: file,
  });
  const payload = (await response.json().catch(() => null)) as {
    src?: string;
    width?: number;
    height?: number;
    error?: { message?: string };
  } | null;
  if (!response.ok || payload?.src === undefined)
    throw new Error(payload?.error?.message ?? '이미지를 올리지 못했습니다.');
  return { src: payload.src, width: payload.width ?? 0, height: payload.height ?? 0 };
}

/** 사이트 이미지 미리보기 주소. 올린 이미지는 워크벤치에서, 블로그에 있는 이미지는 블로그에서 읽는다. */
export function siteImagePreview(src: string): { primary: string; fallback: string } {
  const fallback = `https://gze1206.net${src}`;
  const name = src.startsWith('/img/portfolio/') ? src.slice('/img/portfolio/'.length) : null;
  return {
    primary:
      name && /^[a-z0-9][a-z0-9-]*\.(?:png|jpg|webp)$/u.test(name)
        ? `/api/site/images/${name}`
        : fallback,
    fallback,
  };
}

/** 공개 초안 본문 이미지를 올린다(NOR-219 AC-6). 본문에 넣을 파일 이름과 자산 id 를 돌려받는다. */
export async function uploadPublicAsset(
  documentId: string,
  file: File,
): Promise<{ readonly id: string; readonly reference: string; readonly size: number }> {
  const response = await fetch(
    `/api/publish/assets/${encodeURIComponent(documentId)}?name=${encodeURIComponent(file.name)}`,
    {
      method: 'POST',
      headers: { 'content-type': file.type || 'application/octet-stream' },
      body: file,
    },
  );
  const payload = (await response.json().catch(() => null)) as {
    id?: string;
    reference?: string;
    size?: number;
    error?: { message?: string };
  } | null;
  if (!response.ok || payload?.reference === undefined || payload.id === undefined)
    throw new Error(payload?.error?.message ?? '이미지를 올리지 못했습니다.');
  return { id: payload.id, reference: payload.reference, size: payload.size ?? 0 };
}

// 일정(NOR-242·243).
export type { Occurrence, ScheduleEvent, ScheduleEventDraft, ScheduleScope };

export async function listSchedule(
  from: string,
  to: string,
): Promise<{ readonly occurrences: Occurrence[]; readonly problems: readonly unknown[] }> {
  return request(`/api/schedule?from=${from}&to=${to}`);
}

export async function readScheduleEvent(id: string): Promise<ScheduleEvent> {
  return request(`/api/schedule/events/${encodeURIComponent(id)}`);
}

export async function createScheduleEvent(input: ScheduleEventDraft): Promise<ScheduleEvent> {
  return request('/api/schedule/events', { method: 'POST', body: JSON.stringify(input) });
}

export async function updateScheduleEvent(
  id: string,
  scope: ScheduleScope,
  occurrenceDate: string,
  event: ScheduleEventDraft,
): Promise<unknown> {
  return request(`/api/schedule/events/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: JSON.stringify({ scope, occurrenceDate, event }),
  });
}

export async function deleteScheduleEvent(
  id: string,
  scope: ScheduleScope,
  date: string,
): Promise<void> {
  return request(`/api/schedule/events/${encodeURIComponent(id)}?scope=${scope}&date=${date}`, {
    method: 'DELETE',
  });
}

export async function setScheduleCompletion(
  id: string,
  date: string,
  completed: boolean,
): Promise<ScheduleEvent> {
  return request(`/api/schedule/events/${encodeURIComponent(id)}/completion`, {
    method: 'POST',
    body: JSON.stringify({ date, completed }),
  });
}

/** 일지의 ○ 불렛을 같은 날짜의 일정으로 옮긴다(NOR-248). */
export async function scheduleBullet(date: string, id: string): Promise<ScheduleEvent> {
  return request(`/api/days/${date}/bullets/${encodeURIComponent(id)}/schedule`, {
    method: 'POST',
  });
}

export type CalendarConflict = {
  readonly id: string;
  readonly local: ScheduleEvent | null;
  readonly remote: ScheduleEvent | null;
};
export async function listCalendarConflicts(): Promise<{
  readonly conflicts: CalendarConflict[];
  readonly status: 'disabled' | 'waiting' | 'complete' | 'deferred' | 'failed';
}> {
  return request('/api/calendar/conflicts');
}
export async function resolveCalendarConflict(
  id: string,
  choice: 'local' | 'remote',
): Promise<unknown> {
  return request(`/api/calendar/conflicts/${encodeURIComponent(id)}`, {
    method: 'POST',
    body: JSON.stringify({ choice }),
  });
}
