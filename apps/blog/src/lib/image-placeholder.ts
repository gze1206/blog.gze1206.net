/**
 * 대표 이미지가 없는 항목의 플레이스홀더 표기(NOR-268). DOM 을 만지지 않는 순수 함수다.
 */

/** 라틴 문자 제목은 앞 두 단어의 머리글자, 한글 등은 앞 두 글자. 비면 가운뎃점이다. */
export function placeholderMark(title: string): string {
  const text = title.trim();
  if (!text) return '·';
  if (/^[A-Za-z]/u.test(text)) {
    return text
      .split(/\s+/u)
      .slice(0, 2)
      .map((word) => word.charAt(0).toUpperCase())
      .join('');
  }
  return [...text.replace(/\s+/gu, '')].slice(0, 2).join('');
}

/** 주요 기술을 앞에서 세 개까지 가운뎃점으로 잇는다. */
export function placeholderStack(stack: readonly string[] | undefined): string {
  return (stack ?? []).slice(0, 3).join(' · ');
}
