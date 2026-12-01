import { expect, test } from '@playwright/test';

async function projectPaths(page: import('@playwright/test').Page, lang: string) {
  await page.goto(`${lang}/portfolio`);
  const hrefs = await page
    .locator('main a[href*="/portfolio/"]')
    .evaluateAll((as) => as.map((a) => a.getAttribute('href') ?? ''));
  return [...new Set(hrefs.filter((h) => /\/portfolio\/[^/]+\/?$/u.test(h)))];
}

for (const [width, height] of [
  [1366, 768],
  [1080, 768],
  [1366, 650],
] as const) {
  for (const lang of ['', '/en']) {
    test(`NOR-270 AC-1, NOR-270 AC-2: ${lang || '/ko'} ${width}×${height} 대표 성과가 첫 화면 안에 끝난다`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height });
      const paths = await projectPaths(page, lang);
      expect(paths.length).toBeGreaterThan(0);
      for (const path of paths) {
        await page.goto(path);
        const key = page.locator('.key-result');
        if ((await key.count()) === 0) continue;
        const bottom = await key.evaluate((el) => el.getBoundingClientRect().bottom);
        expect(bottom, path).toBeLessThanOrEqual(height);
      }
    });
  }
}

for (const width of [1366, 768, 390]) {
  test(`NOR-270 AC-3, NOR-270 AC-4: ${width}px 대표 이미지는 잘리지 않고 상한을 넘지 않는다`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    for (const path of await projectPaths(page, '')) {
      await page.goto(path);
      const cover = page.locator('.detail__cover');
      const info = await cover.evaluate((el) => {
        const style = getComputedStyle(el);
        const box = el.getBoundingClientRect();
        return {
          fit: style.objectFit,
          height: box.height,
          cap: 32 * parseFloat(getComputedStyle(document.documentElement).fontSize),
          overflow: document.documentElement.scrollWidth > innerWidth,
          isImg: el.tagName === 'IMG',
        };
      });
      if (info.isImg) expect(info.fit, path).toBe('contain');
      expect(info.height, path).toBeLessThanOrEqual(info.cap + 1);
      expect(info.overflow, path).toBe(false);
    }
  });
}
