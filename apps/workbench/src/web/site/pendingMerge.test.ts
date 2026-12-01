import { describe, expect, it } from 'vitest';

import type { SiteEntryData } from '../api.js';
import { mergePending, type PendingChange } from './pendingMerge.js';

const published = (data: Record<string, unknown>): PendingChange => ({
  key: 'experience/aiara',
  removed: null,
  entry: { collection: 'experience', id: 'aiara', data },
});

describe('반영 대기 판정', () => {
  it('NOR-262 AC-1: 키 순서만 다르면 반영된 것으로 보고 대기에서 뺀다', () => {
    // 폼은 새 필드를 끝에 붙이지만 서버는 스키마 순서로 쓴다.
    const sent = {
      organization: '아이아라',
      visible: true,
      summary: '요약',
      en: { role: 'Team 2', summary: 'sum' },
    };
    const main = {
      organization: '아이아라',
      summary: '요약',
      visible: true,
      en: { summary: 'sum', role: 'Team 2' },
    };
    const merged = mergePending(
      [{ collection: 'experience', id: 'aiara', data: main }],
      [published(sent)],
    );
    expect(merged.pending).toEqual([]);
    expect(merged.entries).toEqual([{ collection: 'experience', id: 'aiara', data: main }]);
  });

  it('NOR-262 AC-2: 값이나 배열 순서가 다르면 계속 대기로 남는다', () => {
    const sent = { organization: '아이아라', stack: ['C#', 'Unity'] };
    for (const main of [
      { organization: '다른 곳', stack: ['C#', 'Unity'] },
      { organization: '아이아라', stack: ['Unity', 'C#'] },
      { organization: '아이아라' },
    ]) {
      const merged = mergePending(
        [{ collection: 'experience', id: 'aiara', data: main }],
        [published(sent)],
      );
      expect(merged.pending).toHaveLength(1);
      expect(merged.entries).toEqual([{ collection: 'experience', id: 'aiara', data: sent }]);
    }
  });

  it('NOR-262 AC-1: 배열 안 객체의 키 순서와 값이 undefined 인 키도 무시한다', () => {
    const sent = { rows: [{ b: 1, a: 2 }], gone: undefined };
    const main = { rows: [{ a: 2, b: 1 }] };
    const merged = mergePending(
      [{ collection: 'experience', id: 'aiara', data: main }],
      [published(sent)],
    );
    expect(merged.pending).toEqual([]);
  });

  it('NOR-262 AC-2: 삭제와 이름 바꾸기는 main 에 반영되기 전까지 대기로 남는다', () => {
    const remove: PendingChange = { key: 'experience/aiara', removed: null, entry: null };
    const present: SiteEntryData[] = [{ collection: 'experience', id: 'aiara', data: {} }];
    expect(mergePending(present, [remove]).pending).toHaveLength(1);
    expect(mergePending([], [remove]).pending).toEqual([]);
    const rename: PendingChange = {
      key: 'experience/next',
      removed: 'experience/aiara',
      entry: { collection: 'experience', id: 'next', data: { a: 1 } },
    };
    const next: SiteEntryData = { collection: 'experience', id: 'next', data: { a: 1 } };
    const both = [...present, next];
    expect(mergePending(both, [rename]).pending).toHaveLength(1);
    expect(mergePending([next], [rename]).pending).toEqual([]);
  });
});
