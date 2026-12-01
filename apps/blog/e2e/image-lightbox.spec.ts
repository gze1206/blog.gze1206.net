import { expect, test } from '@playwright/test';

// NOR-280: 포트폴리오 상세(대표 이미지 + 화면 갤러리)의 라이트박스. 글 본문은 image-lightbox-post.spec.ts.
const PROJECT = '/portfolio/glitch-trick';

test('NOR-280 AC-5: 대표 이미지를 버튼으로 노출하고 열고 닫는다', async ({ page }) => {
  await page.goto(PROJECT);
  const trigger = page.getByRole('button', { name: /이미지 크게 보기/u }).first();
  await trigger.click();
  const dialog = page.getByRole('dialog', { name: '이미지 보기' });
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveAttribute('aria-modal', 'true');

  await dialog.getByRole('button', { name: '닫기' }).click();
  await expect(dialog).toBeHidden();

  await trigger.click();
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();

  await trigger.click();
  await expect(dialog).toBeVisible();
  // 이미지 바깥(왼쪽 위 모서리)을 누르면 닫힌다.
  await page.mouse.click(8, 100);
  await expect(dialog).toBeHidden();

  await trigger.click();
  await expect(dialog).toBeVisible();
  await page.goBack();
  await expect(dialog).toBeHidden();
  await expect(page).toHaveURL(new RegExp(`${PROJECT}$`, 'u'));
});

test('NOR-280 AC-6: 여러 장이면 위치를 보이고 키보드로 넘긴다', async ({ page }) => {
  await page.goto(PROJECT);
  const triggers = page.locator('img[data-lightbox][role="button"]');
  const total = await triggers.count();
  expect(total).toBeGreaterThan(1);
  await triggers.first().click();
  const dialog = page.getByRole('dialog', { name: '이미지 보기' });
  await expect(dialog.getByText(`1 / ${total}`)).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await expect(dialog.getByText(`2 / ${total}`)).toBeVisible();
  await expect(dialog.locator('.lightbox__img')).toHaveAttribute('alt', /\S/u);
  await dialog.getByRole('button', { name: '다음 이미지' }).click();
  await expect(dialog.getByText(`3 / ${total}`)).toBeVisible();
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  await expect(dialog.getByText(`1 / ${total}`)).toBeVisible();
  await expect(dialog.getByRole('button', { name: '이전 이미지' })).toBeDisabled();
});

test('NOR-280 AC-7: 배경 스크롤을 잠그고 보던 이미지로 초점을 돌려준다', async ({ page }) => {
  await page.goto(PROJECT);
  const triggers = page.locator('img[data-lightbox][role="button"]');
  const total = await triggers.count();
  await triggers.first().focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: '이미지 보기' });
  await expect(dialog).toBeVisible();
  await expect(page.locator('html')).toHaveCSS('overflow', 'hidden');
  // 초점은 다이얼로그 안에 갇힌다.
  for (let step = 0; step < 8; step += 1) {
    await page.keyboard.press('Tab');
    // 초점이 문서 본문의 다른 요소로 나가면 안 된다(브라우저 UI 로 나가면 body 가 된다).
    expect(
      await page.evaluate(
        () =>
          document.activeElement === document.body ||
          document.activeElement?.closest('dialog') !== null,
      ),
    ).toBe(true);
  }
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(page.locator('html')).not.toHaveCSS('overflow', 'hidden');
  // 한 장 넘겼으므로 두 번째 이미지가 초점을 받는다.
  expect(total).toBeGreaterThan(1);
  await expect(triggers.nth(1)).toBeFocused();
});

test('NOR-280 AC-8: 카드 썸네일·플레이스홀더·로고에는 붙지 않는다', async ({ page }) => {
  for (const path of ['/', '/portfolio', '/about', '/experience/devcat']) {
    await page.goto(path);
    await expect(page.locator('img[data-lightbox]')).toHaveCount(0);
    await expect(page.locator('.lightbox-trigger')).toHaveCount(0);
    await expect(page.locator('.lightbox')).toHaveCount(0);
  }
  await page.goto('/portfolio/boss-toss');
  // 대표 이미지만 있고 갤러리가 없으면 한 장짜리 묶음이다. 이전·다음은 숨긴다.
  await page.getByRole('button', { name: /이미지 크게 보기/u }).click();
  const dialog = page.getByRole('dialog', { name: '이미지 보기' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', { name: '다음 이미지' })).toBeHidden();
});

test('NOR-280 AC-9: 영어 페이지는 영어 문구를 쓴다', async ({ page }) => {
  await page.goto(`/en${PROJECT}`);
  await page
    .getByRole('button', { name: /View image larger/u })
    .first()
    .click();
  const dialog = page.getByRole('dialog', { name: 'Image viewer' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Close' })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Next image' })).toBeVisible();
});

test('NOR-280 AC-10: 움직임 줄이기에서는 애니메이션 없이 열고 닫는다', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(PROJECT);
  await page
    .getByRole('button', { name: /이미지 크게 보기/u })
    .first()
    .click();
  const dialog = page.getByRole('dialog', { name: '이미지 보기' });
  await expect(dialog).toBeVisible();
  expect(await dialog.evaluate((el) => el.getAnimations({ subtree: true }).length)).toBe(0);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
});

test('NOR-280 AC-5: 이미지를 누르면 확대하고 다시 누르면 돌아온다', async ({ page }) => {
  await page.goto(PROJECT);
  await page
    .getByRole('button', { name: /이미지 크게 보기/u })
    .first()
    .click();
  const image = page.locator('.lightbox__img');
  await expect(image).toBeVisible();
  // 열리는 모핑이 끝난 뒤의 크기를 잰다.
  await expect.poll(() => image.evaluate((el) => el.getAnimations().length)).toBe(0);
  const box = await image.boundingBox();
  const width = box?.width ?? 0;
  await page.mouse.click(640, 400);
  await expect
    .poll(async () => (await image.boundingBox())?.width ?? 0)
    .toBeGreaterThan(width * 1.5);
  await page.mouse.click(640, 400);
  await expect.poll(async () => (await image.boundingBox())?.width ?? 0).toBeLessThan(width * 1.1);
  await expect(page.getByRole('dialog', { name: '이미지 보기' })).toBeVisible();
});

test('NOR-280 AC-7: Esc 를 연달아 눌러도 스크롤 잠금과 숨긴 썸네일이 풀린다', async ({ page }) => {
  await page.goto(PROJECT);
  const trigger = page.getByRole('button', { name: /이미지 크게 보기/u }).first();
  await trigger.click();
  await expect(page.getByRole('dialog', { name: '이미지 보기' })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: '이미지 보기' })).toBeHidden();
  await expect(page.locator('html')).not.toHaveCSS('overflow', 'hidden');
  await expect(trigger).toBeVisible();
  await expect(trigger).toBeFocused();
});
