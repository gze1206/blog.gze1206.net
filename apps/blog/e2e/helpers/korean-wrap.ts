import type { Page } from '@playwright/test';

export interface WrapProblem {
  kind: 'mid-word' | 'orphan' | 'overflow';
  text: string;
  where: string;
}

/**
 * 화면에 그려진 한글 줄바꿈의 문제를 찾는다(NOR-273).
 * - mid-word: 공백 없이 이어진 단어(글자·숫자, 한쪽은 한글)가 줄 경계에서 끊김(예: '플레이어 / 블 광고').
 *   텍스트 노드 경계(`<a>링크</a>를`)를 넘어 이어서 본다. 하이픈·가운뎃점·괄호는 정당한 끊김으로 본다.
 * - orphan: 여러 줄 블록의 마지막 줄에 한글이 한 글자(와 문장부호)만 남음.
 * - overflow: 문서가 가로로 넘침.
 * 글자 하나씩 Range 로 위치를 읽는다. 코드·수식·그림은 건너뛰고, 투명(opacity 0)·숨김 요소는 보이는 것만
 * 읽는다. `aria-hidden` 장식(플레이스홀더)은 눈에는 보이므로 읽는다.
 */
export const findWrapProblems = (page: Page): Promise<WrapProblem[]> =>
  page.evaluate(() => {
    type Problem = { kind: 'mid-word' | 'orphan' | 'overflow'; text: string; where: string };
    const HANGUL = /[가-힣]/u;
    const WORDISH = /[\p{L}\p{N}]/u;
    const PUNCT = /^[\p{P}\p{S}]$/u;
    const problems: Problem[] = [];
    const skip = 'pre, code, kbd, samp, .katex, svg, script, style, mjx-container';
    const describe = (element: Element) =>
      `${element.tagName.toLowerCase()}${element.className ? `.${String(element.className).split(/\s+/u)[0]}` : ''}`;
    /** 줄 상자를 만드는 가장 가까운 조상(인라인이 아닌 것). */
    const blockOf = (element: Element): Element => {
      let current: Element | null = element;
      while (current && current !== document.body) {
        const display = getComputedStyle(current).display;
        if (display !== 'inline' && display !== 'contents') return current;
        current = current.parentElement;
      }
      return element;
    };
    interface Cell {
      line: number;
      char: string;
    }
    const cells = new Map<Element, Cell[]>();
    const previous = new Map<Element, { line: number; char: string; height: number }>();
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.textContent ?? '';
      const parent = node.parentElement;
      if (!parent || text.trim() === '' || parent.closest(skip)) continue;
      if (!parent.checkVisibility({ checkVisibilityCSS: true, opacityProperty: true })) continue;
      const block = blockOf(parent);
      const list = cells.get(block) ?? [];
      for (let i = 0; i < text.length; i++) {
        const char = text[i] ?? '';
        // 공백은 단어의 끝이다. 줄 끝에서 접힌 공백은 폭이 0 이라 위치를 못 읽으므로 먼저 처리한다.
        if (char.trim() === '') {
          previous.delete(block);
          continue;
        }
        range.setStart(node, i);
        range.setEnd(node, i + 1);
        const rect = range.getClientRects()[0];
        if (!rect || rect.width === 0) continue;
        // 글자 크기가 다른 인라인이 섞여도 같은 줄이 되도록 아랫선(기준선 근처)으로 줄을 센다.
        const line = Math.round(rect.bottom);
        const before = previous.get(block);
        if (
          before &&
          Math.abs(line - before.line) > Math.min(rect.height, before.height) / 2 &&
          WORDISH.test(char) &&
          WORDISH.test(before.char) &&
          (HANGUL.test(char) || HANGUL.test(before.char))
        ) {
          problems.push({
            kind: 'mid-word',
            text: `${before.char}|${text.slice(i, i + 6)}`,
            where: describe(block),
          });
        }
        list.push({ line, char });
        previous.set(block, { line, char, height: rect.height });
      }
      cells.set(block, list);
    }
    for (const [block, chars] of cells) {
      const lines = [...new Set(chars.map((entry) => entry.line))].sort((a, b) => a - b);
      // 줄 아랫선은 글자 크기에 따라 몇 px 어긋나므로 가까운 값은 같은 줄로 묶는다.
      const merged: number[] = [];
      for (const value of lines) {
        const last = merged[merged.length - 1];
        if (last === undefined || value - last > 6) merged.push(value);
      }
      if (merged.length < 2) continue;
      const lastLine = merged[merged.length - 1] ?? 0;
      const last = chars.filter((entry) => Math.abs(entry.line - lastLine) <= 6);
      const hangul = last.filter((entry) => HANGUL.test(entry.char));
      const rest = last.filter((entry) => !HANGUL.test(entry.char));
      if (hangul.length === 1 && rest.every((entry) => PUNCT.test(entry.char))) {
        problems.push({
          kind: 'orphan',
          text: (block.textContent ?? '').trim().slice(-14),
          where: describe(block),
        });
      }
    }
    if (document.documentElement.scrollWidth > window.innerWidth + 1) {
      problems.push({
        kind: 'overflow',
        text: `${document.documentElement.scrollWidth}>${window.innerWidth}`,
        where: 'html',
      });
    }
    return problems;
  });
