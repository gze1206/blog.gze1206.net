/**
 * 대표 이미지가 없는 항목의 플레이스홀더 표기(NOR-268). DOM 을 만지지 않는 순수 함수다.
 */

const LEADING_SYMBOLS = /^[^\p{L}\p{N}]+/u;
/** 한글 등 첫 단어를 통째로 쓰는 상한(코드포인트). 넘으면 자르지 않고 가운뎃점으로 대신한다. */
const MAX_WORD = 6;

/**
 * 자리표시에 크게 보여 줄 문구. 지정한 `label` 이 있으면 그대로 쓴다(NOR-272).
 * 없으면 라틴 문자 제목은 앞 두 단어의 머리글자, 한글이나 숫자로 시작하는 제목은 **첫 단어 통째**다.
 * 한글 단어를 앞 두 글자로 자르면 뜻이 어색해지기 때문이다(예: '게임듀오' → '게임'). 첫 단어가 길면
 * 가운뎃점이다. 단어 앞의 괄호·이모지 같은 기호는 건너뛰고, 글자를 코드포인트 단위로 세므로 반쪽
 * 문자가 나오지 않는다. 글자도 숫자도 없으면 가운뎃점이다.
 */
export function placeholderMark(title: string, label?: string): string {
  const given = label?.trim();
  if (given) return given;
  const words = title
    .normalize('NFC')
    .trim()
    .split(/\s+/u)
    .map((word) => word.replace(LEADING_SYMBOLS, ''))
    .filter(Boolean);
  const first = words[0];
  if (!first) return '·';
  if (/^\p{Script=Latin}/u.test(first)) {
    return words
      .slice(0, 2)
      .map((word) => (Array.from(word)[0] ?? '').toUpperCase())
      .join('');
  }
  const letters = Array.from(first);
  return letters.length <= MAX_WORD ? first : '·';
}

/** 주요 기술을 앞에서 세 개까지 가운뎃점으로 잇는다. */
export function placeholderStack(stack: readonly string[] | undefined): string {
  return (stack ?? []).slice(0, 3).join(' · ');
}
