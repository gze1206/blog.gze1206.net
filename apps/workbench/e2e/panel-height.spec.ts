import { expect, type Page, test } from './test.js';

async function openSite(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: '사이트 콘텐츠' }).click();
  await expect(page.getByRole('region', { name: '사이트 콘텐츠' })).toBeVisible();
}

async function bottoms(page: Page) {
  return page.evaluate(() => {
    const bottom = (selector: string) =>
      document.querySelector<HTMLElement>(selector)?.getBoundingClientRect().bottom;
    return {
      viewport: innerHeight,
      scrollHeight: document.documentElement.scrollHeight,
      root: bottom('#root > div'),
      sidebar: bottom('aside'),
      panel: bottom('section[aria-label="사이트 콘텐츠"] > div:last-child'),
    };
  });
}

test('NOR-261 AC-1: html 높이가 뷰포트와 어긋나도 패널이 뷰포트를 채운다', async ({ page }) => {
  await page.setViewportSize({ width: 1357, height: 1300 });
  await openSite(page);
  // dvh 가 옛 값으로 남은 상태를 흉내 낸다(루트가 dvh 클래스를 쓰면 이 값을 따라간다).
  await page.addStyleTag({ content: 'html, body, #root, .h-dvh { height: 850px !important; }' });
  const result = await bottoms(page);
  expect(result.root).toBe(result.viewport);
  expect(result.sidebar).toBe(result.viewport);
  expect(result.panel).toBe(result.viewport);
});

test('NOR-261 AC-2: 창을 키우고 줄여도 패널이 뷰포트를 채운다', async ({ page }) => {
  await page.setViewportSize({ width: 1357, height: 700 });
  await openSite(page);
  for (const height of [900, 1300, 1600, 900]) {
    await page.setViewportSize({ width: 1357, height });
    await expect
      .poll(async () => {
        const result = await bottoms(page);
        return [result.sidebar, result.panel, result.scrollHeight];
      })
      .toEqual([height, height, height]);
  }
});

test('NOR-261 AC-3: 모바일 폭에서도 루트가 뷰포트를 채운다', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await page.addStyleTag({ content: 'html, body, #root, .h-dvh { height: 500px !important; }' });
  const result = await bottoms(page);
  expect(result.root).toBe(result.viewport);
  await page.getByRole('button', { name: /메뉴/ }).first().click();
  await expect(page.locator('aside')).toBeVisible();
});
