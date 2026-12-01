// NOR-273 AC-1 NOR-273 AC-2 NOR-273 AC-3 NOR-273 AC-4 NOR-273 AC-6
import { expect, test } from '@playwright/test';
import { findWrapProblems } from './helpers/korean-wrap';

const WIDTHS = [1366, 1080, 768, 390] as const;
const KO = [
  '/',
  '/portfolio',
  '/portfolio/gameduo-playable-ads',
  '/portfolio/mabinogi-mobile',
  '/about',
  '/blog',
  '/blog/c-9-0-record-type',
  '/topics',
  '/books',
  '/experience/gameduo',
];
const EN = ['/en', '/en/portfolio', '/en/portfolio/gameduo-playable-ads', '/en/about'];

test.describe.configure({ timeout: 90_000 });

for (const width of WIDTHS) {
  test(`NOR-273 AC-1 AC-2 AC-3 ${width}px 한국어 화면에 단어 중간 줄바꿈·고아 줄·가로 넘침이 없다`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const found: string[] = [];
    for (const path of KO) {
      const response = await page.goto(path);
      // 없는 주소(404)를 검사해 거짓 통과하지 않도록 상태를 확인한다.
      expect(response?.status(), `${path} 응답`).toBe(200);
      await page.waitForLoadState('networkidle');
      await page.evaluate(() => document.fonts.ready);
      // 캐러셀은 모든 슬라이드를 차례로 보이게 하며 읽는다(숨겨진 슬라이드는 투명이라 읽히지 않는다).
      const slides = await page.locator('[data-portfolio-hero] [data-slide]').count();
      if (slides > 0) await page.locator('[data-portfolio-hero]').first().hover();
      for (let index = 0; index < Math.max(slides, 1); index++) {
        if (index > 0) {
          await page.locator('[data-portfolio-hero] [data-next]').first().click();
          await page.waitForTimeout(600);
        }
        for (const problem of await findWrapProblems(page)) {
          found.push(`${path}#${index + 1} ${problem.kind} ${problem.text} <${problem.where}>`);
        }
      }
    }
    expect(found).toEqual([]);
  });

  test(`NOR-273 AC-3 ${width}px 영어 화면은 가로로 넘치지 않는다`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    for (const path of EN) {
      await page.goto(path);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
      expect(overflow, path).toBeLessThanOrEqual(1);
    }
  });
}

test('NOR-273 AC-4 word-break: keep-all 은 한국어 문서에만 전역으로 걸린다', async ({ page }) => {
  await page.goto('/about');
  expect(await page.locator('html').evaluate((root) => getComputedStyle(root).wordBreak)).toBe(
    'keep-all',
  );
  await page.goto('/en/about');
  expect(await page.locator('html').evaluate((root) => getComputedStyle(root).wordBreak)).toBe(
    'normal',
  );
});

for (const width of WIDTHS) {
  test(`NOR-273 AC-6 ${width}px 플레이스홀더 라벨은 한 줄이거나 단어 경계에서만 나뉘고 칸 안에 든다`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    for (const path of ['/portfolio', '/portfolio/gameduo-playable-ads']) {
      await page.goto(path);
      await page.waitForLoadState('networkidle');
      const marks = await page
        .locator('[data-placeholder] .image-placeholder__mark')
        .evaluateAll((nodes) =>
          nodes.map((node) => {
            const range = document.createRange();
            range.selectNodeContents(node);
            const rects = [...range.getClientRects()];
            const box = (node.parentElement as HTMLElement).getBoundingClientRect();
            const lines = new Set(rects.map((rect) => Math.round(rect.top))).size;
            return {
              text: node.textContent?.trim() ?? '',
              lines,
              fits: rects.every((rect) => rect.left >= box.left - 1 && rect.right <= box.right + 1),
            };
          }),
        );
      expect(marks.length, path).toBeGreaterThan(0);
      for (const mark of marks) {
        const words = mark.text.split(/\s+/u).length;
        expect(mark.lines, `${path} ${mark.text}`).toBeLessThanOrEqual(words);
        expect(mark.fits, `${path} ${mark.text} 칸 안`).toBe(true);
      }
    }
  });
}
