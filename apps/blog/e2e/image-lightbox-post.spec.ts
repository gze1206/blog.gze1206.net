import { expect, test } from '@playwright/test';

// NOR-280: 글 본문 이미지. 이미지가 여럿인 스모크 글(`/smoke/media`)로 확인하므로 스모크 빌드에서 돈다.
test('NOR-280 AC-5: 글 본문 이미지를 열고, 링크 안의 이미지는 제외한다', async ({ page }) => {
  await page.goto('/smoke/media');
  const triggers = page.locator('img[data-lightbox][role="button"]');
  const total = await triggers.count();
  expect(total).toBeGreaterThan(1);
  await triggers.first().click();
  const dialog = page.getByRole('dialog', { name: '이미지 보기' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText(`1 / ${total}`)).toBeVisible();
  await expect(dialog.locator('.lightbox__img')).toHaveAttribute('alt', '로컬 테스트 이미지');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(triggers.first()).toBeFocused();
  // 링크 안에 있는 이미지에는 버튼 역할을 붙이지 않는다.
  expect(await page.locator('a img[role="button"]').count()).toBe(0);
});

test('NOR-280 AC-6: 캡션이 있으면 함께 보인다', async ({ page }) => {
  await page.goto('/smoke/media');
  const captioned = page.locator('figure:has(figcaption) img[data-lightbox]').first();
  const caption =
    (await captioned.locator('xpath=ancestor::figure//figcaption').textContent()) ?? '';
  expect(caption.trim()).not.toBe('');
  await captioned.click();
  const dialog = page.getByRole('dialog', { name: '이미지 보기' });
  await expect(dialog.locator('.lightbox__caption')).toContainText(caption.trim());
});
