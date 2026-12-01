import type { Page } from '@playwright/test';

export interface WrapProblem {
  kind: 'mid-word' | 'orphan' | 'overflow';
  text: string;
  where: string;
}

/**
 * 화면에 그려진 한글 줄바꿈의 문제를 찾는다(NOR-273).
 * - mid-word: 공백 없이 이어진 한글 단어가 줄 경계에서 끊김(예: '플레이어 / 블 광고').
 * - orphan: 여러 줄 블록의 마지막 줄에 글자가 한 글자만 남음.
 * - overflow: 문서가 가로로 넘침.
 * 글자 하나씩 Range 로 위치를 읽으므로 코드·수식·숨겨진 요소는 건너뛴다.
 */
export const findWrapProblems = (page: Page): Promise<WrapProblem[]> =>
  page.evaluate(() => {
    const HANGUL = /[가-힣]/u;
    const problems: { kind: 'mid-word' | 'orphan' | 'overflow'; text: string; where: string }[] =
      [];
    const skip =
      'pre, code, kbd, samp, .katex, svg, script, style, [aria-hidden="true"], mjx-container';
    const describe = (element: Element) =>
      `${element.tagName.toLowerCase()}${element.className ? `.${String(element.className).split(/\s+/u)[0]}` : ''}`;
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const blocks = new Map<Element, { top: number; char: string }[]>();
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.textContent ?? '';
      const parent = node.parentElement;
      if (!parent || !HANGUL.test(text) || text.length > 1200) continue;
      if (parent.closest(skip)) continue;
      if (!parent.checkVisibility({ checkVisibilityCSS: true, opacityProperty: true })) continue;
      const range = document.createRange();
      const block =
        parent.closest(
          'p, li, h1, h2, h3, h4, dd, dt, figcaption, blockquote, td, th, button, a, label, summary',
        ) ?? parent;
      const list = blocks.get(block) ?? [];
      let previousTop: number | undefined;
      let previousChar = '';
      for (let i = 0; i < text.length; i++) {
        const char = text[i] ?? '';
        range.setStart(node, i);
        range.setEnd(node, i + 1);
        const rect = range.getClientRects()[0];
        if (!rect || rect.width === 0) {
          previousChar = char;
          continue;
        }
        if (
          previousTop !== undefined &&
          Math.abs(rect.top - previousTop) > rect.height / 2 &&
          HANGUL.test(char) &&
          HANGUL.test(previousChar)
        ) {
          const start = Math.max(0, i - 6);
          problems.push({
            kind: 'mid-word',
            text: `${text.slice(start, i)}|${text.slice(i, i + 6)}`,
            where: describe(block),
          });
        }
        if (char.trim() !== '') list.push({ top: Math.round(rect.top), char });
        previousTop = rect.top;
        previousChar = char;
      }
      blocks.set(block, list);
    }
    for (const [block, chars] of blocks) {
      const tops = [...new Set(chars.map((entry) => entry.top))];
      if (tops.length < 2) continue;
      const lastTop = Math.max(...tops);
      const last = chars.filter((entry) => Math.abs(entry.top - lastTop) <= 3);
      // 줄 끝에 다른 글자(영문·기호)가 이어지는 경우는 고아로 보지 않도록 한글 한 글자만 센다.
      if (last.length === 1 && HANGUL.test(last[0]?.char ?? '')) {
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
