import { expect, test } from '@playwright/test';

const WIDTHS = [1366, 1080, 768, 390];
const SCREENS = [
  '/',
  '/about',
  '/experience/gameduo',
  '/portfolio',
  '/portfolio/glitch-trick',
  '/blog',
  '/blog/c-9-0-record-type',
  '/series',
  '/topics',
  '/privacy',
  '/nope-404',
];

for (const lang of ['', '/en']) {
  for (const width of WIDTHS) {
    test(`NOR-264 AC-2: ${lang || '/ko'} ${width}px 경력 항목은 같은 왼쪽 끝을 쓴다`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`${lang}/about`);
      for (const entry of await page.locator('.about__career .career-entry').all()) {
        const left = async (selector: string) =>
          (await entry.locator(selector).first().boundingBox())?.x;
        const organization = await left('.career-entry__organization');
        for (const selector of [
          '.career-entry__summary-text',
          '.career-entry__stack',
          '.career-entry__link',
        ]) {
          if ((await entry.locator(selector).count()) === 0) continue;
          expect(await left(selector), selector).toBeCloseTo(organization ?? -1, 0);
        }
      }
    });

    test(`NOR-264 AC-3: ${lang || '/ko'} ${width}px 경력 항목의 위아래 여백이 같다`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`${lang}/about`);
      for (const li of await page.locator('.career-timeline > li').all()) {
        const gaps = await li.evaluate((item) => {
          const box = item.getBoundingClientRect();
          const kids = [...item.querySelectorAll('.career-entry *')].map((el) =>
            el.getBoundingClientRect(),
          );
          const top = Math.min(...kids.map((r) => r.top));
          const bottom = Math.max(...kids.map((r) => r.bottom));
          return { above: top - box.top, below: box.bottom - bottom };
        });
        // 첫 줄 글자 위 여백과 마지막 줄 아래 여백의 차이는 한 줄 높이 이내여야 한다.
        expect(Math.abs(gaps.above - gaps.below)).toBeLessThanOrEqual(2);
      }
    });
  }
}

test('NOR-264 AC-4: 본문 왼쪽 끝은 읽기 열 하나다', async ({ page }) => {
  await page.setViewportSize({ width: 1080, height: 900 });
  const xs: number[] = [];
  for (const path of ['/blog', '/about', '/privacy', '/nope-404']) {
    await page.goto(path);
    const box = await page.locator('main h1').boundingBox();
    xs.push(Math.round(box?.x ?? -1));
  }
  expect(new Set(xs).size).toBe(1);
});

test('NOR-264 AC-5: 같은 역할의 제목은 같은 크기다', async ({ page }) => {
  const size = async (path: string, selector: string) => {
    await page.goto(path);
    return page
      .locator(selector)
      .first()
      .evaluate((el) => getComputedStyle(el).fontSize);
  };
  const title = await size('/blog', 'main h1');
  expect(await size('/privacy', 'main h1')).toBe(title);
  expect(await size('/nope-404', 'main h1')).toBe(title);
  const section = await size('/about', '#about-career-heading');
  expect(await size('/topics', '.taxonomy-section__title')).toBe(section);
});

for (const lang of ['', '/en']) {
  for (const width of WIDTHS) {
    test(`NOR-264 AC-7: ${lang || '/ko'} ${width}px 대표 화면은 가로로 넘치지 않는다`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      for (const screen of SCREENS) {
        await page.goto(`${lang}${screen}`);
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
          screen,
        ).toBe(true);
      }
    });
  }
}
