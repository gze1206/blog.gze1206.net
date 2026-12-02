import { expect, test } from '@playwright/test';

const SIZES = [
  { name: '1366', width: 1366, height: 900 },
  { name: '390', width: 390, height: 844 },
];

for (const size of SIZES) {
  test.describe(`${size.name}px`, () => {
    test.use({ viewport: { width: size.width, height: size.height } });

    test(`GH-228 AC-1: ${size.name}px 에서 헤더 링크의 눌리는 영역은 높이 24px 이상이다`, async ({
      page,
    }) => {
      await page.goto('/');
      const heights = await page
        .locator('header .site-nav__link')
        .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().height));
      expect(heights.length).toBeGreaterThan(0);
      for (const h of heights) expect(h).toBeGreaterThanOrEqual(24);
    });

    test(`GH-228 AC-2: ${size.name}px 에서 푸터 링크의 눌리는 영역은 높이 24px 이상이다`, async ({
      page,
    }) => {
      await page.goto('/');
      const heights = await page
        .locator('footer .site-nav__link')
        .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().height));
      expect(heights.length).toBeGreaterThan(0);
      for (const h of heights) expect(h).toBeGreaterThanOrEqual(24);
    });
  });
}

test('GH-228 AC-3: 눌리는 영역을 키워도 헤더 높이는 늘어나지 않는다', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  await page.goto('/');
  const height = await page
    .locator('header')
    .first()
    .evaluate((el) => el.getBoundingClientRect().height);
  // 기준값: 링크 높이를 키우기 전 헤더 높이(69px 안팎, 테두리 포함). 70px 를 넘으면 레이아웃이 밀린 것이다.
  expect(height).toBeLessThanOrEqual(70);
});

test('GH-228 AC-4: 언어 전환 글자는 12px 이상이다', async ({ page }) => {
  await page.goto('/');
  const size = await page
    .locator('.lang-toggle')
    .first()
    .evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
  expect(size).toBeGreaterThanOrEqual(12);
});
