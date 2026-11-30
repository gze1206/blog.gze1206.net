import { expect, test } from '@playwright/test';

for (const lang of ['', '/en']) {
  for (const width of [375, 1440]) {
    test(`${lang || '/ko'} at ${width}: about and portfolio layout`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.goto(`${lang}/about`);
      const skills = page.locator('.about__skills');
      const body = page.locator('.about__body');
      expect((await skills.boundingBox())?.width).toBeCloseTo(
        (await body.boundingBox())?.width ?? 0,
        0,
      );
      await expect(page.locator('.about__education .career-entry')).toHaveCount(1);
      const entry = page.locator('.about__career .career-entry').first();
      await entry.locator('summary').click();
      const highlights = await entry.locator('.career-entry__highlights').boundingBox();
      const link = await entry.locator('a').boundingBox();
      expect(link?.x ?? 0).toBeGreaterThanOrEqual((highlights?.x ?? 0) - 1);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
      await page.goto(`${lang}/portfolio`);
      const cards = page.locator('.portfolio-list > li');
      const boxes = await cards.evaluateAll((items) =>
        items.map((item) => {
          const r = item.getBoundingClientRect();
          return { x: r.x, y: r.y, width: r.width, height: r.height };
        }),
      );
      if (!boxes[0] || !boxes[1]) throw new Error('Missing cards');
      if (width > 768) {
        expect(boxes[0].width).toBeCloseTo(boxes[1].width, 0);
        expect(boxes[0].height).toBeCloseTo(boxes[1].height, 0);
      } else expect(boxes[1].y).toBeGreaterThan(boxes[0].y);
      const hero = page.locator('.portfolio-hero');
      const controls = await hero.locator('[data-controls]').boundingBox();
      const title = await hero.locator('[data-slide]:visible h2').boundingBox();
      const linkBox = await hero.locator('[data-slide]:visible a').boundingBox();
      if (!controls || !title || !linkBox || !boxes[0] || !boxes[1])
        throw new Error('Missing layout element');
      for (const box of [title, linkBox]) {
        expect(
          controls.x + controls.width <= box.x ||
            box.x + box.width <= controls.x ||
            controls.y + controls.height <= box.y ||
            box.y + box.height <= controls.y,
        ).toBe(true);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
    });
  }
}

for (const path of ['/', '/en']) {
  test(`${path}: home shortcuts precede recent posts`, async ({ page }) => {
    await page.goto(path);
    const main = page.locator('main');
    const shortcuts = main.locator('.home-shortcuts');
    await expect(shortcuts.locator('a')).toHaveCount(2);
    const links = await shortcuts.boundingBox();
    const posts = await main
      .locator(
        'section[aria-labelledby="recent-posts-heading"], section[aria-labelledby="recent-posts"]',
      )
      .boundingBox();
    if (!links || !posts) throw new Error('Missing home sections');
    expect(links.y + links.height).toBeLessThan(posts.y);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
  });
}
