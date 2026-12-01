// NOR-273 AC-1 NOR-273 AC-2 NOR-273 AC-3 NOR-273 AC-4
import { expect, test } from '@playwright/test';
import { findWrapProblems } from './helpers/korean-wrap';

const WIDTHS = [1366, 1080, 768, 390] as const;
const KO = [
  '/',
  '/portfolio',
  '/portfolio/gameduo-playable-ads',
  '/portfolio/mabinogi-mobile',
  '/about',
  '/posts',
  '/explore',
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
      await page.goto(path);
      await page.evaluate(() => document.fonts.ready);
      for (const problem of await findWrapProblems(page)) {
        found.push(`${path} ${problem.kind} ${problem.text} <${problem.where}>`);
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
