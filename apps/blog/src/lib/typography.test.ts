import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync(new URL('../styles/global.css', import.meta.url), 'utf8').replace(
  /\/\*[\s\S]*?\*\//gu,
  '',
);

/** 선택자 목록(쉼표 구분)에 `selector` 가 정확히 들어 있는 규칙의 선언부를 모두 잇는다. */
const declarationsOf = (selector: string) =>
  [...css.matchAll(/([^{}]+)\{([^}]*)\}/gu)]
    .filter((match) =>
      (match[1] ?? '')
        .split(',')
        .map((part) => part.trim())
        .includes(selector),
    )
    .map((match) => match[2] ?? '')
    .join(';');

describe('기본 타이포(한국어 줄바꿈)', () => {
  it('NOR-273 AC-4: 한국어 문서에만 전역 word-break: keep-all 을 둔다', () => {
    expect(declarationsOf('html:lang(ko)')).toMatch(/word-break\s*:\s*keep-all/u);
    expect(declarationsOf('html')).not.toMatch(/word-break\s*:\s*keep-all/u);
  });

  it('NOR-273 AC-4: 모든 문서가 넘칠 때만 끊는다(overflow-wrap: break-word)', () => {
    expect(declarationsOf('body')).toMatch(/overflow-wrap\s*:\s*break-word/u);
  });

  it('NOR-273 AC-4: 제목은 balance, 문단·목록은 pretty 로 줄을 맞춘다', () => {
    for (const tag of ['h1', 'h2', 'h3']) {
      expect(declarationsOf(tag), tag).toMatch(/text-wrap\s*:\s*balance/u);
    }
    for (const tag of ['p', 'li']) {
      expect(declarationsOf(tag), tag).toMatch(/text-wrap\s*:\s*pretty/u);
    }
  });

  it('NOR-273 AC-4: 코드는 한국어 규칙의 영향을 받지 않는다', () => {
    expect(declarationsOf('pre')).toMatch(/word-break\s*:\s*normal/u);
    // 본문 속 인라인 code 는 한글 단어가 keep-all 을 이어받아야 한다.
    expect(declarationsOf('code')).not.toMatch(/word-break/u);
  });
});
