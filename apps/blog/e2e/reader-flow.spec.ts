import { expect, test } from '@playwright/test';

const WIDTHS = [1366, 768, 390];

const top = async (page: import('@playwright/test').Page, selector: string) =>
  (await page.locator(selector).first().boundingBox())?.y ?? Number.NaN;

for (const lang of ['', '/en']) {
  for (const width of WIDTHS) {
    test(`NOR-266 AC-4, NOR-266 AC-5: ${lang || '/ko'} ${width}px 소개는 행동 영역이 경력보다 위, 책은 경력보다 아래`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`${lang}/about`);
      const lead = await top(page, '.about__lead');
      const actions = await top(page, '.about__actions');
      const career = await top(page, '.about__career');
      expect(lead).toBeLessThan(actions);
      // 리드 바로 뒤에 행동 영역이 온다: 둘은 같은 섹션 안의 이웃이다.
      expect(
        await page.locator('.about__lead + .about__actions').count(),
        'lead 다음 형제가 actions',
      ).toBe(1);
      expect(actions).toBeLessThan(career);
      expect(await page.locator('.about__actions a').count()).toBeGreaterThanOrEqual(3);
      if ((await page.locator('.about__side').count()) > 0) {
        const side = await top(page, '.about__side');
        expect(side).toBeGreaterThan(career);
        if ((await page.locator('.about__education').count()) > 0) {
          expect(side).toBeGreaterThan(await top(page, '.about__education'));
        }
      }
      // 첫 화면 안에 이름·리드·행동이 들어온다.
      // 모바일은 문단이 길게 줄바꿈되므로 행동 영역의 시작이 첫 화면 안이면 된다.
      const box = await page.locator('.about__actions').evaluate((el) => {
        const r = el.getBoundingClientRect();
        return { top: r.top, bottom: r.bottom };
      });
      expect(width >= 768 ? box.bottom : box.top).toBeLessThanOrEqual(900);
    });
  }
}

test('NOR-266 AC-6: 글 끝 관련 글은 댓글보다 위에 있다', async ({ page }) => {
  await page.goto('/blog/c-9-0-record-type');
  const related = page.locator('.related-posts');
  await expect(related).toBeVisible();
  expect(await related.locator('a').count()).toBeLessThanOrEqual(3);
  expect(await related.locator('a').count()).toBeGreaterThan(0);
  expect(await top(page, '.related-posts')).toBeLessThan(await top(page, '#comments'));
  for (const href of await related
    .locator('a')
    .evaluateAll((as) => as.map((a) => a.getAttribute('href') ?? ''))) {
    expect(href.startsWith('/en/')).toBe(false);
  }
});

test('NOR-266 AC-7: 포트폴리오 상세는 대표 성과가 정보표보다 위에 있다', async ({ page }) => {
  for (const lang of ['', '/en']) {
    await page.goto(`${lang}/portfolio/glitch-trick`);
    expect(await top(page, '.key-result')).toBeLessThan(await top(page, '.meta-panel'));
  }
});
