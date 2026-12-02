import { expect, test, type CDPSession } from '@playwright/test';

test('NOR-281 AC-5: 목록 카드의 빈 곳을 누르면 상세로 이동하고 안의 외부 링크는 따로 동작한다', async ({
  page,
  context,
}) => {
  await page.goto('/portfolio');
  const card = page.locator('.portfolio-card', { hasText: 'Glitch Trick' }).first();
  // 외부 링크(플레이)는 카드 이동 대신 새 탭으로 열린다.
  const popup = context.waitForEvent('page');
  await card.locator('a[data-kind="play"]').click();
  expect(new URL((await popup).url()).hostname).toContain('itch.io');
  await expect(page).toHaveURL(/\/portfolio\/?$/u);

  // 본문 안의 링크도 카드 덮개 위에서 따로 동작한다.
  const inline = card.locator('.portfolio-card__tagline a.inline-link');
  await expect(inline).toHaveAttribute(
    'href',
    /^https:\/\/itch\.io\/jam\/bezi-jam-15\?utm_source=gze1206\.net&utm_medium=portfolio&utm_campaign=glitch-trick/u,
  );
  expect(
    await inline.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      return element.contains(
        document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2),
      );
    }),
  ).toBe(true);

  // 스택 영역(링크가 아닌 빈 곳)을 누르면 상세로 이동한다.
  await card.locator('.portfolio-card__stack').scrollIntoViewIfNeeded();
  const box = await card.locator('.portfolio-card__stack').boundingBox();
  if (!box) throw new Error('stack box missing');
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(page).toHaveURL(/\/portfolio\/glitch-trick\/?$/u);
});

test('NOR-281 AC-5: 카드의 키보드 포커스는 하나이고 포커스 표시는 카드 전체에 보인다', async ({
  page,
}) => {
  await page.goto('/portfolio');
  const card = page.locator('.portfolio-card').first();
  const link = card.locator('a.stretched-link');
  await link.focus();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Shift+Tab');
  await expect(link).toBeFocused();
  expect(await card.evaluate((element) => getComputedStyle(element).outlineStyle)).toBe('solid');
  const duplicate = card.locator('a[aria-hidden="true"]');
  await expect(duplicate).toHaveAttribute('tabindex', '-1');
});

for (const path of ['/portfolio', '/']) {
  test(`NOR-281 AC-6: 캐러셀 슬라이드의 빈 곳을 누르면 상세로 이동하고 버튼은 따로 동작한다 (${path})`, async ({
    page,
  }) => {
    await page.goto(path);
    const hero = page.locator('[data-portfolio-hero]').first();
    const count = await hero.locator('[data-slide]').count();
    await hero.locator('[data-pause]').click();
    await hero.locator('[data-next]').click();
    await expect(hero.locator('[data-status]')).toHaveText(`2 / ${count}`);
    await expect(page).toHaveURL(new RegExp(`${path === '/' ? '/$' : '/portfolio/?$'}`, 'u'));
    await hero.locator('[data-prev]').click();
    await expect(hero.locator('[data-status]')).toHaveText(`1 / ${count}`);
    await page.waitForTimeout(600);

    const body = await hero
      .locator('[data-slide]')
      .first()
      .locator('.portfolio-hero__body')
      .boundingBox();
    if (!body) throw new Error('body box missing');
    await page.mouse.click(body.x + body.width - 6, body.y + 6);
    await expect(page).toHaveURL(/\/portfolio\/[a-z0-9-]+\/?$/u);
  });
}

test.describe('스와이프', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  let session: CDPSession;
  test.beforeEach(async ({ page }) => {
    session = await page.context().newCDPSession(page);
  });
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x: number, y: number) =>
    session.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: type === 'touchEnd' ? [] : [{ x, y }],
    });

  test('NOR-281 AC-6: 스와이프로 넘길 때는 상세로 이동하지 않는다', async ({ page }) => {
    await page.goto('/portfolio');
    const hero = page.locator('[data-portfolio-hero]').first();
    const count = await hero.locator('[data-slide]').count();
    const box = await hero.locator('[data-viewport]').boundingBox();
    if (!box) throw new Error('viewport box missing');
    const y = box.y + Math.min(box.height / 2, 60);
    const startX = box.x + box.width * 0.8;
    await touch('touchStart', startX, y);
    for (const step of [-20, -60, -120]) await touch('touchMove', startX + step, y);
    await touch('touchEnd', startX - 120, y);
    await expect(hero.locator('[data-status]')).toHaveText(`2 / ${count}`);
    // 브라우저가 끌기 직후 click 을 만들어 내는 경우도 삼켜져 이동하지 않는다.
    await hero
      .locator('[data-slide]')
      .nth(1)
      .locator('a.stretched-link')
      .evaluate((link) =>
        link.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })),
      );
    await page.waitForTimeout(800);
    await expect(page).toHaveURL(/\/portfolio\/?$/u);
  });
});
