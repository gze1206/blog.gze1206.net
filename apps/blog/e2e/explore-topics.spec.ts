import { expect, test } from '@playwright/test';

test('NOR-269 AC-17: /topics 는 한국어 정적 목록과 그래프를 함께 보여 준다', async ({ page }) => {
  await page.goto('/topics');
  await expect(page.locator('main h1')).toBeVisible();
  // 기본 보기는 분류 지도다(NOR-274). 글 관계 그래프는 두 번째 보기다.
  await expect(page.locator('.taxonomy-map')).toBeVisible();
  await expect(page.locator('.post-graph__list summary')).toBeVisible();
  await page.getByRole('button', { name: '글 관계' }).click();
  await expect(page.locator('.post-graph').first()).toBeVisible();
  // 그래프가 뜨지 않아도 갈 수 있는 정적 목록(카테고리)이 있다.
  await expect(page.locator('main a[href^="/category/"]').first()).toBeVisible();
});

test('NOR-269 AC-23: /en/topics 는 영어 페이지로 그래프 섹션을 보여 준다', async ({ page }) => {
  await page.goto('/en/topics');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.locator('main h1')).toContainText('connects');
  await expect(page.locator('.taxonomy-map')).toBeVisible();
  await expect(page.locator('header a[href="/en/topics"]')).toBeVisible();
  await page.getByRole('button', { name: 'Post graph' }).click();
  // 영어 글이 없으면 빈 상태 문구를, 있으면 영어 글만 노드가 된다.
  const nodes = await page.locator('.post-graph__node').count();
  if (nodes === 0) await expect(page.locator('.post-graph').first()).toContainText('No posts');
  for (const link of await page.locator('.post-graph__node').all()) {
    await expect(link).toHaveAttribute('href', /^\/en\/blog\//u);
  }
});
