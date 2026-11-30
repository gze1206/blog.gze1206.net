import path from 'node:path';

import { expect, type Page, test } from '@playwright/test';

async function expectViewportOwnedByPanels(page: Page) {
  const dimensions = await page.evaluate(() => {
    window.scrollTo(0, document.documentElement.scrollHeight);
    const sidebar = document.querySelector<HTMLElement>('aside');
    const panel = document.querySelector<HTMLElement>(
      'section[aria-label="사이트 콘텐츠"] > div:last-child',
    );
    if (!sidebar || !panel) throw new Error('스크롤 패널을 찾을 수 없습니다');
    return {
      viewport: innerHeight,
      document: document.documentElement.scrollHeight,
      scroll: scrollY,
      sidebarBottom: sidebar.getBoundingClientRect().bottom,
      panelBottom: panel.getBoundingClientRect().bottom,
      panelHeight: panel.clientHeight,
      panelScrollHeight: panel.scrollHeight,
    };
  });
  expect(dimensions.document).toBe(dimensions.viewport);
  expect(dimensions.scroll).toBe(0);
  expect(dimensions.sidebarBottom).toBe(dimensions.viewport);
  expect(dimensions.panelBottom).toBe(dimensions.viewport);
  expect(dimensions.panelScrollHeight).toBeGreaterThan(dimensions.panelHeight);
}

test('긴 포트폴리오 검토와 발행에서 바깥 문서가 아닌 패널을 스크롤한다', async ({ page }) => {
  // 브라우저가 공개 사이트로 폴백하지 않도록 동일한 공개 이미지를 로컬에서 돌려준다.
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== 'http://127.0.0.1:4174') return route.abort();
    if (url.pathname.startsWith('/api/site/images/')) {
      const name = path.basename(url.pathname);
      return route.fulfill({
        path: path.resolve('../blog/public/img/portfolio', name),
        contentType: 'image/webp',
      });
    }
    return route.continue();
  });
  await page.setViewportSize({ width: 1376, height: 1124 });
  await page.goto('/');
  await page.getByRole('button', { name: '사이트 콘텐츠' }).click();
  const site = page.getByRole('region', { name: '사이트 콘텐츠' });
  await site.getByRole('button', { name: 'Glitch Trick' }).click();
  await expect(site.locator('img')).toHaveCount(4);
  await expect
    .poll(() =>
      site
        .locator('img')
        .evaluateAll((images) =>
          images.every(
            (image) =>
              image instanceof HTMLImageElement && image.complete && image.naturalWidth > 0,
          ),
        ),
    )
    .toBe(true);
  await expectViewportOwnedByPanels(page);
  await site.getByRole('button', { name: '링크 추가' }).click();
  await site.getByLabel('링크 1 데모').fill('https://noru0806.itch.io/glitch-trick');
  await site.getByRole('button', { name: '검토' }).click();
  await expect(site.getByLabel('사이트 콘텐츠 diff')).toContainText('glitch-trick');
  await expectViewportOwnedByPanels(page);
  await site.getByRole('button', { name: '나란히', exact: true }).click();
  await expectViewportOwnedByPanels(page);
  await site.getByRole('button', { name: '발행', exact: true }).click();
  await expect(site.getByRole('status')).toContainText('발행을 맡겼습니다');
  await expect(page.getByRole('region', { name: '발행 진행' })).toBeVisible();
  await expectViewportOwnedByPanels(page);
  await page.setViewportSize({ width: 800, height: 500 });
  await expectViewportOwnedByPanels(page);
});
