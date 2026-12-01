// NOR-255 AC-2 NOR-255 AC-3 NOR-255 AC-4 NOR-255 AC-5 NOR-255 AC-6
import { expect, test } from '@playwright/test';

for (const path of ['/portfolio', '/en/portfolio']) {
  test(`${path}: NOR-255 AC-2 AC-3 AC-4 최신순 목록과 자동 순환 및 정지`, async ({ page }) => {
    await page.clock.install();
    await page.goto(path);
    const hero = page.locator('[data-portfolio-hero]');
    const slides = hero.locator('[data-slide]');
    const status = hero.locator('[data-status]');
    const cards = page.locator('.portfolio-list > li');
    const count = await slides.count();
    await expect(cards).toHaveCount(count);
    const slideLinks = await slides
      .locator('a')
      .evaluateAll((links) => links.map((link) => link.getAttribute('href')));
    const cardLinks = await cards
      .locator('h2 a')
      .evaluateAll((links) => links.map((link) => link.getAttribute('href')));
    expect(slideLinks).toEqual(cardLinks);
    const entries = await cards.evaluateAll((items) =>
      items.map((item) => ({
        id: item.querySelector('h2 a')?.getAttribute('href')?.split('/').pop() ?? '',
        period: item.querySelector('.portfolio-card')?.getAttribute('data-start') ?? '',
        priority: Number(
          item.querySelector('.portfolio-card')?.getAttribute('data-priority') ?? Infinity,
        ),
      })),
    );
    const startMonth = (period: string) => {
      const match = /^(\d{4})\.(0[1-9]|1[0-2])/.exec(period);
      return match ? Number(match[1]) * 12 + Number(match[2]) : -1;
    };
    expect(entries).toEqual(
      [...entries].sort(
        (a, b) =>
          a.priority - b.priority ||
          startMonth(b.period) - startMonth(a.period) ||
          a.id.localeCompare(b.id, 'en'),
      ),
    );
    if (count < 2) {
      await expect(hero.locator('[data-controls]')).toHaveCount(0);
      return;
    }
    await expect(slides.nth(0)).toBeVisible();
    await expect(slides.nth(1)).toHaveCSS('opacity', '0');
    await expect(slides.nth(0).locator('img')).toHaveAttribute('fetchpriority', 'high');
    await expect(slides.nth(1).locator('img')).toHaveAttribute('loading', 'eager');
    if (count > 2) await expect(slides.nth(2).locator('img')).toHaveAttribute('loading', 'lazy');
    await expect
      .poll(() =>
        slides
          .nth(1)
          .locator('img')
          .evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0),
      )
      .toBe(true);
    await expect(status).toHaveAttribute('aria-live', 'off');
    await page.clock.fastForward(7000);
    await expect(status).toHaveText(`2 / ${count}`);
    await expect(status).toHaveAttribute('aria-live', 'off');
    await hero.hover();
    await page.clock.fastForward(14000);
    await expect(status).toHaveText(`2 / ${count}`);
    await hero.locator('[data-pause]').click();
    await hero.locator('[data-next]').click();
    await expect(status).toHaveAttribute('aria-live', 'polite');
    await page.mouse.move(0, 0);
    await page.locator('h1').click();
    await page.clock.fastForward(14000);
    await expect(status).toHaveText(`${(2 % count) + 1} / ${count}`);
    await hero.locator('[data-pause]').click();
    await page.mouse.move(0, 0);
    await page.clock.fastForward(14000);
    await expect(status).toHaveText(`${(2 % count) + 1} / ${count}`);
    await page.locator('h1').click();
    await page.clock.fastForward(7000);
    await expect(status).toHaveText(`${(3 % count) + 1} / ${count}`);
    for (let index = 3 % count; index < count; index++) {
      await hero.locator('[data-next]').click();
      await expect(status).toHaveText(`${((index + 1) % count) + 1} / ${count}`);
    }
    await expect(slides.locator('a')).toHaveCount(count);
    await expect(hero.getByRole('link')).toHaveCount(1);
  });
}

test('NOR-255 AC-3 AC-5 동작 줄이기와 JavaScript 미실행 폴백', async ({
  browser,
  page,
}, testInfo) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.clock.install();
  await page.goto('/portfolio');
  const count = await page.locator('[data-slide]').count();
  if (count < 2) {
    await expect(page.locator('[data-controls]')).toHaveCount(0);
    return;
  }
  const pause = page.locator('[data-pause]');
  await expect(pause).toHaveText('재생');
  await page.clock.fastForward(14000);
  await expect(page.locator('[data-status]')).toHaveText(`1 / ${count}`);
  await pause.click();
  await page.mouse.move(0, 0);
  await page.locator('h1').click();
  await page.clock.fastForward(7000);
  await expect(page.locator('[data-status]')).toHaveText(`2 / ${count}`);
  const context = await browser.newContext({ javaScriptEnabled: false });
  const noJs = await context.newPage();
  await noJs.goto('/portfolio');
  const noJsOpacity = await noJs
    .locator('[data-slide]')
    .evaluateAll((slides) => slides.map((slide) => getComputedStyle(slide).opacity));
  expect(noJsOpacity.filter((opacity) => opacity !== '0')).toHaveLength(1);
  await expect(noJs.locator('[data-controls]')).toBeHidden();
  const staticHero = await noJs.locator('[data-portfolio-hero]').boundingBox();
  const interactiveHero = await page.locator('[data-portfolio-hero]').boundingBox();
  expect(staticHero?.height).toBe(interactiveHero?.height);
  await noJs.locator('.portfolio-list img').last().scrollIntoViewIfNeeded();
  await expect
    .poll(() =>
      noJs
        .locator('.portfolio-list img')
        .last()
        .evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0),
    )
    .toBe(true);
  await noJs.screenshot({ path: testInfo.outputPath('portfolio-no-js.png'), fullPage: true });
  await expect(noJs.locator('.portfolio-list h2')).toHaveCount(count);
  await expect(noJs.locator('.portfolio-list h2 a').first()).toBeVisible();
  await context.close();
});

test('NOR-255 AC-4 AC-6 키보드 포커스와 작은 화면에서 레이아웃 유지', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.clock.install();
  await page.goto('/portfolio');
  const hero = page.locator('[data-portfolio-hero]');
  const count = await hero.locator('[data-slide]').count();
  if (count < 2) {
    await expect(page.locator('[data-controls]')).toHaveCount(0);
    return;
  }
  const before = await hero.boundingBox();
  await hero.locator('[data-next]').focus();
  await page.clock.fastForward(14000);
  await expect(hero.locator('[data-status]')).toHaveText(`1 / ${count}`);
  await page.keyboard.press('Enter');
  await expect(hero.locator('[data-status]')).toHaveText(`2 / ${count}`);
  expect((await hero.boundingBox())?.height).toBe(before?.height);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await expect(hero.getByRole('link')).toHaveCount(1);
  await page.keyboard.press('Tab');
  await expect(hero.locator('[data-pause]')).toBeFocused();
});
