/**
 * 경력기술서 PDF 의 줄바꿈(NOR-273). 한국어도 띄어쓰기에서만 줄을 바꾸고, 한 줄보다 긴 단어만 글자
 * 단위로 끊는다. 줄 끝에서 넘치는 순간 이어지던 단어(공백이 아닌 글자의 연속)를 통째로 다음 줄로
 * 넘기므로 단어 중간에서 끊기거나 문장부호만 홀로 남지 않는다.
 */

/** 통째로 넘기는 단어의 최대 길이. 이보다 길면 글자 단위로 끊는다. */
const MAX_WORD = 24;
const WORD_TAIL = /\S+$/u;
/** 줄 머리에 오면 안 되는 문장부호(금칙). 넘치면 앞 글자와 함께 다음 줄로 간다. */
const NO_LINE_START = /^[,.;:!?)\]}”’、。]$/u;

export function wrapText(
  value: string,
  width: number,
  measure: (text: string) => number,
): string[] {
  const result: string[] = [];
  for (const paragraph of value.split('\n')) {
    let line = '';
    for (const character of paragraph) {
      if (line && measure(line + character) > width) {
        const word = WORD_TAIL.exec(line)?.[0] ?? '';
        if (word && word.length < line.length && word.length <= MAX_WORD && /\S/u.test(character)) {
          result.push(line.slice(0, line.length - word.length).trimEnd());
          line = word + character;
        } else if (
          NO_LINE_START.test(character) &&
          Array.from(line).length > 1 &&
          !/\s$/u.test(line)
        ) {
          // 줄머리 금칙 문장부호는 앞 글자(와 앞의 금칙 문장부호들)를 데리고 다음 줄로 간다.
          const body = Array.from(line);
          let tail = character;
          while (body.length > 1 && NO_LINE_START.test(body[body.length - 1] ?? '')) {
            tail = (body.pop() ?? '') + tail;
          }
          tail = (body.pop() ?? '') + tail;
          result.push(body.join('').trimEnd());
          line = tail;
        } else {
          result.push(line.trimEnd());
          line = character.trimStart();
        }
      } else line += character;
    }
    result.push(line);
  }
  return result;
}
