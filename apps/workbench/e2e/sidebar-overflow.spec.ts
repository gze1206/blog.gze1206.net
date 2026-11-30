import { expect, type Locator, type Page, test } from '@playwright/test';

const korean =
  '아주 긴 한국어 문서 제목으로 사이드바의 줄임 처리와 버튼 접근성을 확인하기 위한 재현 데이터입니다';
const english =
  'AnExtremelyLongUnbrokenEnglishDocumentTitleForTestingSidebarHorizontalOverflowAndTruncation';
const category = 'ExtremelyLongUnbrokenEnglishCategoryNameForSidebarOverflowDiagnosis';
const siteTitle =
  'AnExtremelyLongUnbrokenEnglishSiteSeriesTitleForTestingSidebarHorizontalOverflowAndButtons';

async function noHorizontalScroll(element: Locator) {
  const dimensions = await element.evaluate((node) => ({
    client: node.clientWidth,
    scroll: node.scrollWidth,
  }));
  expect(dimensions.scroll).toBeLessThanOrEqual(dimensions.client + 1);
}

async function openSidebar(page: Page, mobile: boolean) {
  if (mobile) await page.getByRole('button', { name: '메뉴 열기' }).click();
  return page.getByRole('complementary', { name: '사이드바' });
}

for (const { name, width, height, mobile } of [
  { name: 'narrow desktop', width: 800, height: 800, mobile: false },
  { name: 'mobile', width: 375, height: 812, mobile: true },
]) {
  test(`NOR-233 AC-4: ${name} 긴 문서 트리와 사이트 목록을 조작할 수 있다`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/');
    const sidebar = await openSidebar(page, mobile);
    const group = sidebar.getByRole('group', { name: `${category} 2개` });
    const title = group.getByRole('button', { name: new RegExp(english) });
    await expect(title).toBeAttached();
    await expect(group.getByRole('button', { name: new RegExp(korean) })).toBeAttached();
    await expect(title).toContainText('미발행', { timeout: 15_000 });
    await expect(group.getByRole('button').first()).toContainText(korean);
    await noHorizontalScroll(sidebar);
    const vertical = await sidebar.evaluate((node) => {
      node.scrollTop = node.scrollHeight;
      return { top: node.scrollTop, height: node.scrollHeight, client: node.clientHeight };
    });
    expect(vertical.height).toBeGreaterThan(vertical.client);
    expect(vertical.top).toBeGreaterThan(0);
    const summary = group.locator('summary');
    await summary.focus();
    await page.keyboard.press('Enter');
    await expect(group).not.toHaveAttribute('open');
    await page.keyboard.press('Enter');
    await expect(group).toHaveAttribute('open');
    await page.keyboard.press('Tab');
    await expect(group.getByRole('button').first()).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByLabel('Markdown 문서')).toBeVisible();
    if (mobile) await openSidebar(page, true);
    await sidebar.getByRole('button', { name: '사이트 콘텐츠', exact: true }).click();
    const site = page.getByRole('region', { name: '사이트 콘텐츠' });
    const siteButton = site.getByRole('button', { name: siteTitle });
    await expect(siteButton).toBeVisible();
    const seriesList = site.getByRole('heading', { name: '시리즈', exact: true }).locator('../..');
    await expect(seriesList.getByRole('button').nth(1)).toHaveText(siteTitle);
    await noHorizontalScroll(site.locator(':scope > div').first());
    await siteButton.focus();
    await page.keyboard.press('Enter');
    await expect(site.getByLabel('설명')).toBeVisible();
    await site.getByLabel('설명').fill('긴 제목과 배지 확인');
    await site.getByRole('button', { name: '검토', exact: true }).click();
    await site.getByRole('button', { name: '발행', exact: true }).click();
    await expect(site.getByRole('status')).toContainText('발행을 맡겼습니다');
    await expect(site.getByRole('button', { name: new RegExp(siteTitle) })).toContainText(
      '반영 대기',
    );
    await noHorizontalScroll(site.locator(':scope > div').first());
    if (mobile) await openSidebar(page, true);
    await noHorizontalScroll(sidebar);
  });
}
