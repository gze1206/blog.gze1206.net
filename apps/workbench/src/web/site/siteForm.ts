/**
 * 사이트 콘텐츠 폼의 칸 정의와 값 변환 (NOR-208 AC-7).
 *
 * 폼은 원본 JSON 의 사본을 고친다. 정의에 없는 필드는 건드리지 않으므로, 손으로 넣어 둔 값이 화면을
 * 거쳤다고 사라지지 않는다.
 */
import type { SiteCollection } from '../api.js';

export interface RowColumn {
  readonly key: string;
  readonly label: string;
  readonly optional?: boolean;
  readonly number?: boolean;
  readonly lines?: boolean;
}

export type SiteField =
  | {
      readonly key: string;
      readonly label: string;
      readonly type: 'text' | 'textarea';
      readonly optional?: boolean;
      /** 입력을 표준 형식으로 고친다(NOR-236). */
      readonly normalize?: (value: string) => string;
      readonly placeholder?: string;
      readonly number?: boolean;
    }
  | {
      readonly key: string;
      readonly label: string;
      readonly type: 'lines' | 'paragraphs';
      /** 비우면 빈 배열 대신 키를 지운다. 스키마가 빈 배열을 받지 않는 선택 목록에 쓴다. */
      readonly optional?: boolean;
    }
  /** 정해진 값 가운데 하나를 고른다. 비우면 키를 지운다(NOR-262). */
  | {
      readonly key: string;
      readonly label: string;
      readonly type: 'select';
      readonly options: readonly { readonly value: string; readonly label: string }[];
      /** 키가 없을 때 목록에서 보이는 값. */
      readonly defaultValue: string;
    }
  | {
      readonly key: string;
      readonly label: string;
      readonly type: 'boolean';
      readonly defaultValue?: boolean;
    }
  | { readonly key: string; readonly label: string; readonly type: 'date' }
  /** 사이트 경로를 적거나 이미지를 올려 채운다(NOR-219). */
  | {
      readonly key: string;
      readonly label: string;
      readonly type: 'image';
      readonly optional?: boolean;
    }
  | {
      readonly key: string;
      readonly label: string;
      readonly type: 'rows';
      readonly columns: readonly RowColumn[];
      /** 행마다 이미지를 올리고 미리 본다(경로·너비·높이를 채운다). */
      readonly images?: boolean;
    };

export type Row = Record<string, string>;
export type FormValue = string | boolean | Row[];
type Data = Readonly<Record<string, unknown>>;

const LOOSE_PERIOD = /^(\d{4})\.(\d{1,2})\s*[-–—~]\s*(?:(\d{4})\.(\d{1,2})|(현재))$/u;

/**
 * 구분자·공백·한 자리 월만 다른 경력·포트폴리오 기간을 `YYYY.MM – YYYY.MM` 으로 고친다(NOR-236).
 * 그 밖의 입력은 그대로 돌려줘 계약 검사가 오류를 보이게 한다.
 */
export function normalizeExperiencePeriod(value: string): string {
  const match = LOOSE_PERIOD.exec(value.trim());
  if (match === null) return value;
  const month = (text: string | undefined) => (text ?? '').padStart(2, '0');
  const end = match[5] ?? `${match[3]}.${month(match[4])}`;
  return `${match[1]}.${month(match[2])} – ${end}`;
}

export const SITE_FIELDS: Record<SiteCollection, readonly SiteField[]> = {
  profile: [
    { key: 'name', label: '이름', type: 'text' },
    { key: 'headline', label: '직함', type: 'text' },
    { key: 'tagline', label: '홈 한 줄', type: 'text', optional: true },
    { key: 'introduction', label: '소개', type: 'textarea' },
    { key: 'skills', label: '기술(한 줄에 하나)', type: 'lines' },
    {
      key: 'skillGroups',
      label: '기술 그룹',
      type: 'rows',
      columns: [
        { key: 'title', label: '그룹 제목' },
        { key: 'items', label: '설명(한 줄에 하나)', lines: true },
      ],
    },
    { key: 'about', label: '소개 페이지 문단(빈 줄로 구분)', type: 'paragraphs' },
    // 영어판(NOR-251·252). 비면 블로그가 한국어 값을 쓴다. 라벨은 영어로 써서 한국어 칸 라벨과 겹치지 않게 한다.
    { key: 'en.name', label: 'EN · Name', type: 'text', optional: true },
    { key: 'en.headline', label: 'EN · Headline', type: 'text', optional: true },
    { key: 'en.tagline', label: 'EN · Tagline', type: 'text', optional: true },
    { key: 'en.introduction', label: 'EN · Introduction', type: 'textarea', optional: true },
    {
      key: 'en.skillGroups',
      label: 'EN · Skill groups',
      type: 'rows',
      columns: [
        { key: 'title', label: 'Group title' },
        { key: 'items', label: 'Items (one per line)', lines: true },
      ],
    },
    { key: 'en.about', label: 'EN · About paragraphs (blank line between)', type: 'paragraphs' },
    {
      key: 'links',
      label: '링크',
      type: 'rows',
      columns: [
        { key: 'label', label: '이름' },
        { key: 'url', label: '주소' },
        { key: 'handle', label: '계정', optional: true },
      ],
    },
  ],
  experience: [
    {
      key: 'kind',
      label: '구분',
      type: 'select',
      options: [
        { value: 'experience', label: '경력' },
        { value: 'education', label: '학력' },
      ],
      defaultValue: 'experience',
    },
    { key: 'organization', label: '회사', type: 'text' },
    { key: 'role', label: '역할', type: 'text' },
    {
      key: 'period',
      label: '기간',
      type: 'text',
      normalize: normalizeExperiencePeriod,
      placeholder: '2025.05 – 2025.09 또는 2025.05 – 현재',
    },
    { key: 'endDate', label: '끝난 날짜', type: 'date' },
    { key: 'summary', label: '한 줄 설명 (요약 화면)', type: 'text', optional: true },
    { key: 'team', label: '팀', type: 'text', optional: true },
    { key: 'stack', label: '기술 스택(한 줄에 하나)', type: 'lines', optional: true },
    { key: 'projects', label: '관련 프로젝트 id(한 줄에 하나)', type: 'lines', optional: true },
    { key: 'highlights', label: '한 일(한 줄에 하나)', type: 'lines' },
    { key: 'visible', label: '공개', type: 'boolean' },
    { key: 'en.organization', label: 'EN · Organization', type: 'text', optional: true },
    { key: 'en.role', label: 'EN · Role', type: 'text', optional: true },
    { key: 'en.summary', label: 'EN · One-line summary', type: 'text', optional: true },
    { key: 'en.team', label: 'EN · Team', type: 'text', optional: true },
    { key: 'en.stack', label: 'EN · Stack (one per line)', type: 'lines' },
    { key: 'en.highlights', label: 'EN · Highlights (one per line)', type: 'lines' },
  ],
  portfolio: [
    {
      key: 'showInPortfolio',
      label: '공개 포트폴리오에 수록',
      type: 'boolean',
      defaultValue: true,
    },
    { key: 'showInResume', label: '경력기술서 PDF에 수록', type: 'boolean', defaultValue: true },
    { key: 'title', label: '제목', type: 'text' },
    { key: 'tagline', label: '한 줄 설명 (요약 화면)', type: 'text', optional: true },
    { key: 'team', label: '팀 (예: 게임로직3팀, 1인 개발)', type: 'text', optional: true },
    { key: 'achievement', label: '대표 성과 한 줄', type: 'text', optional: true },
    {
      key: 'placeholderLabel',
      label: '이미지 없을 때 표기 (16자 이내, 예: 플레이어블 광고)',
      type: 'text',
      optional: true,
    },
    {
      key: 'priority',
      label: '중요도 순서 (작은 수부터)',
      type: 'text',
      optional: true,
      number: true,
    },
    {
      key: 'cases',
      label: '사례',
      type: 'rows',
      columns: [
        { key: 'title', label: '제목' },
        { key: 'situation', label: '상황' },
        { key: 'task', label: '과제' },
        { key: 'action', label: '행동' },
        { key: 'result', label: '결과' },
      ],
    },
    {
      key: 'en.cases',
      label: 'EN · Cases',
      type: 'rows',
      columns: [
        { key: 'title', label: 'Title' },
        { key: 'situation', label: 'Situation' },
        { key: 'task', label: 'Task' },
        { key: 'action', label: 'Action' },
        { key: 'result', label: 'Result' },
      ],
    },
    { key: 'summary', label: '요약', type: 'textarea' },
    { key: 'role', label: '역할', type: 'text', optional: true },
    {
      key: 'period',
      label: '기간',
      type: 'text',
      optional: true,
      normalize: normalizeExperiencePeriod,
      placeholder: '2026.04 – 2026.12 또는 2026.04 – 현재(선택)',
    },
    { key: 'stack', label: '기술(한 줄에 하나)', type: 'lines' },
    { key: 'highlights', label: '한 일(한 줄에 하나)', type: 'lines' },
    {
      key: 'links',
      label: '링크',
      type: 'rows',
      columns: [
        { key: 'play', label: '플레이(본편)', optional: true },
        { key: 'store', label: '스토어', optional: true },
        { key: 'repo', label: '저장소', optional: true },
        { key: 'demo', label: '데모', optional: true },
        { key: 'video', label: '영상', optional: true },
        { key: 'article', label: '글', optional: true },
        { key: 'label', label: '표시명(선택, 주소 하나일 때)', optional: true },
        { key: 'labelEn', label: 'EN · Label', optional: true },
      ],
    },
    {
      key: 'media',
      label: '이미지',
      type: 'rows',
      images: true,
      columns: [
        { key: 'src', label: '경로' },
        { key: 'alt', label: '대체 텍스트' },
        { key: 'width', label: '너비', number: true },
        { key: 'height', label: '높이', number: true },
        { key: 'caption', label: '설명', optional: true },
      ],
    },
    { key: 'thumbnail', label: '썸네일', type: 'image', optional: true },
    { key: 'en.title', label: 'EN · Title', type: 'text', optional: true },
    { key: 'en.summary', label: 'EN · Summary', type: 'textarea', optional: true },
    { key: 'en.role', label: 'EN · Role', type: 'text', optional: true },
    { key: 'en.tagline', label: 'EN · One-line summary', type: 'text', optional: true },
    { key: 'en.team', label: 'EN · Team', type: 'text', optional: true },
    { key: 'en.achievement', label: 'EN · Key result', type: 'text', optional: true },
    {
      key: 'en.placeholderLabel',
      label: 'EN · Label without image (max 16 chars, e.g. Playable Ads)',
      type: 'text',
      optional: true,
    },
    { key: 'en.highlights', label: 'EN · Highlights (one per line)', type: 'lines' },
  ],
  series: [
    { key: 'name', label: '이름', type: 'text' },
    { key: 'slug', label: 'slug', type: 'text' },
    { key: 'description', label: '설명', type: 'textarea' },
    { key: 'en.name', label: 'EN · Name', type: 'text', optional: true },
    { key: 'en.description', label: 'EN · Description', type: 'textarea', optional: true },
  ],
};

const NEW_DATA: Record<SiteCollection, Data> = {
  profile: { name: '', headline: '', introduction: '', skills: [] },
  experience: { organization: '', role: '', period: '', highlights: [], visible: true },
  portfolio: { title: '', summary: '', stack: [] },
  series: { name: '', slug: '', description: '' },
};

export function newSiteData(collection: SiteCollection): Record<string, unknown> {
  return structuredClone(NEW_DATA[collection]) as Record<string, unknown>;
}

/** `en.headline` → `{ parent: 'en', child: 'headline' }`. 점이 없으면 null. */
function splitKey(key: string): { parent: string; child: string } | null {
  const dot = key.indexOf('.');
  return dot < 0 ? null : { parent: key.slice(0, dot), child: key.slice(dot + 1) };
}

/** 데이터에서 칸에 보일 값을 꺼낸다. */
export function toFormValue(field: SiteField, data: Data): FormValue {
  // 영어 칸(`en.headline`)은 `en` 안의 값을 읽는다(NOR-252).
  const nested = splitKey(field.key);
  if (nested !== null) {
    const parent = data[nested.parent];
    const inner = parent !== null && typeof parent === 'object' ? (parent as Data) : {};
    return toFormValue({ ...field, key: nested.child } as SiteField, inner);
  }
  const value = data[field.key];
  switch (field.type) {
    case 'boolean':
      return value === undefined ? (field.defaultValue ?? false) : value === true;
    case 'select':
      return typeof value === 'string' && value !== '' ? value : field.defaultValue;
    case 'lines':
      return Array.isArray(value) ? value.map(String).join('\n') : '';
    case 'paragraphs':
      return Array.isArray(value) ? value.map(String).join('\n\n') : '';
    case 'rows':
      return Array.isArray(value)
        ? value.map((item, index) => {
            const record = (item ?? {}) as Record<string, unknown>;
            // 원래 행을 함께 들고 다녀, 되돌려 쓸 때 화면에 없는 필드와 순서를 지킨다.
            // 행 id 는 데이터 순서로 정해 다시 그려도 같다. 올리기 결과를 맞는 행에 넣는 데 쓴다.
            const row: Row = { [ROW_ID]: `i${index}`, [ROW_SOURCE]: JSON.stringify(record) };
            for (const column of field.columns) {
              const cell = record[column.key];
              row[column.key] =
                column.lines && Array.isArray(cell)
                  ? cell.map(String).join('\n')
                  : cell === undefined
                    ? ''
                    : String(cell);
            }
            return row;
          })
        : [];
    default:
      if (field.type === 'text' && field.number && typeof value === 'number') return String(value);
      return typeof value === 'string' ? value : '';
  }
}

/** 칸의 값을 데이터에 되돌려 쓴다. 비운 선택 칸은 키를 지운다. */
export function applyFormValue(
  data: Data,
  field: SiteField,
  value: FormValue,
): Record<string, unknown> {
  // 영어 칸은 `en` 안에 쓴다. 빈 칸은 지우고, 영어 칸이 모두 비면 `en` 을 지운다(NOR-252).
  const nested = splitKey(field.key);
  if (nested !== null) {
    const parent = data[nested.parent];
    const inner: Record<string, unknown> = {
      ...(parent !== null && typeof parent === 'object' ? (parent as Data) : {}),
    };
    const updated = applyFormValue(inner, { ...field, key: nested.child } as SiteField, value);
    const written = updated[nested.child];
    if (written === '' || written === null || (Array.isArray(written) && written.length === 0))
      Reflect.deleteProperty(updated, nested.child);
    const next: Record<string, unknown> = { ...data };
    if (Object.keys(updated).length === 0) Reflect.deleteProperty(next, nested.parent);
    else next[nested.parent] = updated;
    return next;
  }
  const next: Record<string, unknown> = { ...data };
  switch (field.type) {
    case 'boolean':
      next[field.key] = value === true;
      return next;
    case 'select':
      if (value === '') Reflect.deleteProperty(next, field.key);
      else next[field.key] = String(value);
      return next;
    case 'lines': {
      const lines = String(value)
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line !== '');
      if (field.optional && lines.length === 0) Reflect.deleteProperty(next, field.key);
      else next[field.key] = lines;
      return next;
    }
    case 'paragraphs':
      next[field.key] = String(value)
        .split(/\n\s*\n/u)
        .map((paragraph) => paragraph.trim())
        .filter((paragraph) => paragraph !== '');
      return next;
    case 'rows': {
      const rows = Array.isArray(value) ? value : [];
      next[field.key] = rows.map((row) => {
        const item = parseRowSource(row[ROW_SOURCE]);
        for (const column of field.columns) {
          const cell = (row[column.key] ?? '').trim();
          if (cell === '' && column.optional) {
            Reflect.deleteProperty(item, column.key);
            continue;
          }
          item[column.key] = column.lines
            ? cell
                .split('\n')
                .map((line) => line.trim())
                .filter(Boolean)
            : column.number && /^\d+$/u.test(cell)
              ? Number(cell)
              : cell;
        }
        return item;
      });
      return next;
    }
    case 'date': {
      const text = String(value).trim();
      if (text === '') next[field.key] = null;
      else next[field.key] = text;
      return next;
    }
    default: {
      const text = String(value);
      if (field.optional && text.trim() === '')
        return Object.fromEntries(Object.entries(next).filter(([key]) => key !== field.key));
      next[field.key] =
        field.type === 'text' && field.number && /^\d+$/u.test(text) ? Number(text) : text;
      return next;
    }
  }
}

/** 행에 원래 객체를 담아 두는 칸. 화면에는 보이지 않는다. */
const ROW_SOURCE = '\u0000source';
const ROW_ID = '\u0000id';
let newRows = 0;

/** 행을 가리키는 id. 행을 지우거나 더해도 바뀌지 않는다. */
export function rowId(row: Row): string {
  return row[ROW_ID] ?? '';
}

function parseRowSource(source: string | undefined): Record<string, unknown> {
  if (source === undefined) return {};
  try {
    const parsed: unknown = JSON.parse(source);
    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)
      ? { ...(parsed as Record<string, unknown>) }
      : {};
  } catch {
    return {};
  }
}

/** 행 목록에 넣을 빈 행. */
export function emptyRow(field: Extract<SiteField, { type: 'rows' }>): Row {
  newRows += 1;
  return {
    [ROW_ID]: `n${newRows}`,
    ...Object.fromEntries(field.columns.map((column) => [column.key, ''])),
  };
}
