// NOR-260 AC-4 NOR-260 AC-5 NOR-260 AC-6 NOR-260 AC-7 NOR-260 AC-8
import { expect, test } from '@playwright/test';

const HOMES = [
  { home: '/', portfolio: '/portfolio', en: false },
  { home: '/en', portfolio: '/en/portfolio', en: true },
];

for (const { home, portfolio, en } of HOMES) {
  test(`${home}: NOR-260 AC-4 미니 캐러셀은 포트폴리오 히어로와 같은 항목·순서이고 상세로 잇는다`, async ({
    page,
  }) => {
    await page.goto(portfolio);
    const expected = await page
      .locator('[data-portfolio-hero] [data-slide] a')
      .evaluateAll((links) => links.map((link) => link.getAttribute('href')));
    await page.goto(home);
    const hero = page.locator('.home-hero [data-portfolio-hero]');
    const slides = hero.locator('[data-slide]');
    const links = await slides
      .locator('a')
      .evaluateAll((items) => items.map((link) => link.getAttribute('href')));
    expect(links).toEqual(expected);
    expect(links.length).toBeGreaterThan(0);
    const first = slides.first();
    await expect(first.locator('img')).toBeVisible();
    await expect(first.locator('h2')).not.toBeEmpty();
    await expect(first.locator('.portfolio-hero__tagline')).not.toBeEmpty();
    await expect(first.locator('.portfolio-hero__meta')).toContainText(/\d{4}\.\d{2}/);
    await expect(first.locator('a')).toHaveAttribute(
      'href',
      new RegExp(`^${en ? '/en' : ''}/portfolio/`),
    );
  });

  test(`${home}: NOR-260 AC-5 키보드로 넘기고 감소된 동작에서는 정지로 시작한다`, async ({
    page,
  }) => {
    await page.clock.install();
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(home);
    const hero = page.locator('.home-hero [data-portfolio-hero]');
    const slides = hero.locator('[data-slide]');
    const count = await slides.count();
    test.skip(count < 2, '항목이 둘 이상일 때만 제어가 있다');
    const status = hero.locator('[data-status]');
    await expect(status).toHaveText(`1 / ${count}`);
    await page.clock.fastForward(8000);
    await expect(status).toHaveText(`1 / ${count}`);
    await hero.locator('[data-next]').focus();
    await page.keyboard.press('Enter');
    await expect(status).toHaveText(`2 / ${count}`);
    await expect(slides.nth(0)).toHaveAttribute('inert', '');
    await expect(slides.nth(1)).not.toHaveAttribute('inert', '');
    const pause = hero.locator('[data-pause]');
    await expect(pause).toHaveText(en ? 'Play' : '재생');
    await pause.focus();
    await page.keyboard.press('Enter');
    await expect(pause).toHaveText(en ? 'Pause' : '일시정지');
  });

  test(`${home}: NOR-260 AC-6 모바일 390px 은 가로로 넘치지 않고 캐러셀이 낮다`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(home);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    const box = await page.locator('.home-hero [data-portfolio-hero]').boundingBox();
    if (!box) throw new Error('미니 캐러셀이 없다');
    expect(box.height).toBeLessThanOrEqual(844 / 3);
  });

  test(`${home}: NOR-260 AC-7 데스크톱 1366px 에서 소개와 캐러셀이 한 줄에 놓인다`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1366, height: 800 });
    await page.goto(home);
    const lead = await page.locator('.home-hero__lead').boundingBox();
    const showcase = await page.locator('.home-hero__showcase').boundingBox();
    if (!lead || !showcase) throw new Error('히어로 두 칸이 없다');
    expect(showcase.x).toBeGreaterThanOrEqual(lead.x + lead.width);
    expect(showcase.x + showcase.width / 2).toBeGreaterThan(1366 / 2);
    expect(Math.abs(lead.y + lead.height / 2 - (showcase.y + showcase.height / 2))).toBeLessThan(8);
  });

  test(`${home}: NOR-260 AC-8 최근 기록 칸은 그대로다`, async ({ page }) => {
    await page.goto(home);
    const section = page.locator(
      'section[aria-labelledby="recent-posts-heading"], section[aria-labelledby="recent-posts"]',
    );
    await expect(section.locator('h2')).toHaveText(en ? 'Recent posts' : '쓰면서 정리한 것들');
    await expect(section.locator('a[href^="/blog"], a[href^="/en/blog"]').first()).toBeVisible();
    if (!en) await expect(section.locator('.home-recent-posts > *')).toHaveCount(2);
  });
}
