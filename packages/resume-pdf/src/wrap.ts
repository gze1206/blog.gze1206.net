/**
 * 경력기술서 PDF 의 줄바꿈(NOR-273). 한국어도 띄어쓰기에서만 줄을 바꾸고, 한 줄보다 긴 단어만 글자
 * 단위로 끊는다. 줄 끝에서 넘치는 순간 이어지던 단어(공백이 아닌 글자의 연속)를 통째로 다음 줄로
 * 넘기므로 단어 중간에서 끊기거나 문장부호만 홀로 남지 않는다.
 */

/** 통째로 넘기는 단어의 최대 길이. 이보다 길면 글자 단위로 끊는다. */
const MAX_WORD = 24;
/** 괄호로 묶은 덧말이 이 길이 이하이면 괄호 안에서 줄을 바꾸지 않는다(NOR-282). */
const MAX_PAREN = 24;
/** 줄 머리에 오면 안 되는 문장부호(금칙). 넘치면 앞 글자와 함께 다음 줄로 간다. */
const NO_LINE_START = /^[,.;:!?)\]}”’、。]$/u;

/** 24자 이하 괄호 덧말 안의 공백 위치(글자 단위). 이 공백에서는 줄을 바꾸지 않는다. */
function keptSpaces(chars: string[]): boolean[] {
  const kept = chars.map(() => false);
  const open: number[] = [];
  for (const [index, character] of chars.entries()) {
    if (character === '(') open.push(index);
    else if (character === ')') {
      const start = open.pop();
      if (start === undefined || index - start - 1 > MAX_PAREN) continue;
      for (let at = start + 1; at < index; at++) if (/\s/u.test(chars[at] ?? '')) kept[at] = true;
    }
  }
  return kept;
}

/** 줄 끝에서 통째로 넘길 덧붙은 단어. 짧은 괄호 덧말은 괄호부터 한 단어로 본다. */
function tailOf(line: string, kept: boolean[]): string {
  const chars = Array.from(line);
  let start = chars.length;
  while (start > 0 && (!/\s/u.test(chars[start - 1] ?? '') || kept[start - 1])) start--;
  const space = chars.findIndex((character, at) => at >= start && kept[at]);
  if (space >= 0) {
    const open = chars.lastIndexOf('(', space);
    if (open >= start) start = open;
  }
  return chars.slice(start).join('');
}

export function wrapText(
  value: string,
  width: number,
  measure: (text: string) => number,
): string[] {
  const result: string[] = [];
  for (const paragraph of value.split('\n')) {
    const kept = keptSpaces(Array.from(paragraph));
    let line = '';
    let lineKept: boolean[] = [];
    for (const [at, character] of Array.from(paragraph).entries()) {
      const flag = kept[at] ?? false;
      if (line && measure(line + character) > width) {
        const word = tailOf(line, lineKept);
        if (
          word &&
          word.length < line.length &&
          word.length <= MAX_WORD &&
          (/\S/u.test(character) || flag)
        ) {
          result.push(line.slice(0, line.length - word.length).trimEnd());
          line = word + character;
          lineKept = [...lineKept.slice(lineKept.length - Array.from(word).length), flag];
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
          lineKept = [...lineKept.slice(body.length), flag];
        } else {
          result.push(line.trimEnd());
          line = character.trimStart();
          lineKept = line ? [flag] : [];
        }
      } else {
        line += character;
        lineKept.push(flag);
      }
    }
    result.push(line);
  }
  return result;
}
