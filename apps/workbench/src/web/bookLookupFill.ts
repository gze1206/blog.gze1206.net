import type { BookMetadata } from './api.js';

/** 조회 결과로 책 등록 양식의 글 칸을 채울 값. 칸은 쉼표로 이은 문자열이다. */
export function bookLookupFill(metadata: BookMetadata): {
  title: string;
  authors: string;
  translators: string;
} {
  return {
    title: metadata.title,
    authors: metadata.authors.join(', '),
    // 이전 조회의 역자가 남지 않게, 없으면 비운다.
    translators: (metadata.translators ?? []).join(', '),
  };
}
