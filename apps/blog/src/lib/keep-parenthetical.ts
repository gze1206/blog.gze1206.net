/** 괄호 덧말이 이 길이 이하이면 괄호 안에서 줄을 바꾸지 않는다. PDF 의 `wrap.ts` 와 같은 값이다. */
const MAX_PAREN = 20;
const NBSP = ' ';

/**
 * 짧은 괄호 덧말 안의 공백을 줄바꿈 없는 공백으로 바꿔 덧말이 통째로 다음 줄로 넘어가게 한다(NOR-282).
 * 20자를 넘는 덧말과 짝이 맞지 않는 괄호는 건드리지 않는다.
 */
export function keepParenthetical(text: string): string {
  return text.replaceAll(/\(([^()]{0,20})\)/gu, (group, inner: string) =>
    inner.length <= MAX_PAREN ? `(${inner.replaceAll(/\s+/gu, NBSP)})` : group,
  );
}
