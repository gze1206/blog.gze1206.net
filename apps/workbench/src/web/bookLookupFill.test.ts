import { describe, expect, it } from 'vitest';

import { bookLookupFill } from './bookLookupFill.js';

describe('bookLookupFill', () => {
  it('GH-250 AC-5: 조회 결과의 역자로 역자 칸을 채운다', () => {
    expect(
      bookLookupFill({
        title: '리팩터링',
        authors: ['마틴 파울러'],
        translators: ['개앞맵시', '남기혁'],
        source: '국립중앙도서관',
      }),
    ).toEqual({ title: '리팩터링', authors: '마틴 파울러', translators: '개앞맵시, 남기혁' });
  });

  it('GH-250 AC-5: 역자가 없으면 역자 칸을 비운다', () => {
    expect(
      bookLookupFill({ title: '클린코드', authors: ['로버트 마틴'], source: '국립중앙도서관' }),
    ).toEqual({ title: '클린코드', authors: '로버트 마틴', translators: '' });
  });
});
