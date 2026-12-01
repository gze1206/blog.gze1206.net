// NOR-267 AC-6 NOR-267 AC-7 NOR-267 AC-8 NOR-267 AC-9 NOR-267 AC-10 NOR-275 AC-6
import { expect, test } from '@playwright/test';

test('NOR-267 AC-6 목록 항목과 상세 페이지에 짝이 되는 모핑 표지가 있다', async ({ page }) => {
  await page.goto('/portfolio');
  const cards = page.locator('.portfolio-card[data-morph-href]');
  expect(await cards.count()).toBeGreaterThan(1);
  for (const card of await cards.all()) {
    await expect(card.locator('[data-morph-title]')).toHaveCount(1);
    await expect(card.locator('[data-morph-image]')).toHaveCount(1);
  }
  const slides = page.locator('[data-portfolio-hero] [data-slide][data-morph-href]');
  expect(await slides.count()).toBe(await cards.count());
  const href = await cards.first().getAttribute('data-morph-href');
  expect(href).toMatch(/^\/portfolio\//u);

  await page.goto(href ?? '/portfolio');
  await expect(page.locator('h1[data-morph-title]')).toHaveCount(1);
  await expect(page.locator('.detail__cover[data-morph-image]')).toHaveCount(1);

  await page.goto('/blog');
  const posts = page.locator('article[data-morph-href]');
  expect(await posts.count()).toBeGreaterThan(0);
  await expect(posts.first().locator('[data-morph-title]')).toHaveCount(1);
  await page.goto((await posts.first().getAttribute('data-morph-href')) ?? '/blog');
  await expect(page.locator('h1[data-morph-title]')).toHaveCount(1);

  await page.goto('/about');
  const entries = page.locator('.career-entry[data-morph-href]');
  expect(await entries.count()).toBeGreaterThan(0);
  await expect(entries.first().locator('[data-morph-title]')).toHaveCount(1);
  await page.goto((await entries.first().getAttribute('data-morph-href')) ?? '/about');
  await expect(page.locator('h1[data-morph-title]')).toHaveCount(1);
});

test('NOR-267 AC-7 목록에서 상세로 갔다 돌아와도 캐러셀·테마·검색·언어 전환이 정상이다', async ({
  page,
}) => {
  await page.addInitScript(() => localStorage.setItem('gze1206-theme', 'dark'));
  await page.goto('/portfolio');
  await page.locator('.portfolio-card h2 a').first().click();
  await expect(page).toHaveURL(/\/portfolio\/[^/]+\/?$/u);
  await expect(page.locator('html')).toHaveClass(/\bdark\b/u);
  await page.goBack();
  await expect(page).toHaveURL(/\/portfolio\/?$/u);

  const hero = page.locator('[data-portfolio-hero]');
  const count = await hero.locator('[data-slide]').count();
  await hero.locator('[data-next]').click();
  await expect(hero.locator('[data-status]')).toHaveText(`2 / ${count}`);

  await page.keyboard.press('ControlOrMeta+k');
  const input = page.getByRole('dialog', { name: '블로그 검색' }).getByRole('combobox');
  await expect(input).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(input).toBeHidden();

  await page.getByRole('button', { name: /모드로 전환/u }).click();
  await expect(page.locator('html')).not.toHaveClass(/\bdark\b/u);

  await page.getByRole('link', { name: 'English', exact: false }).first().click();
  await expect(page).toHaveURL(/\/en\/portfolio\/?$/u);
  await expect(page.locator('html')).toHaveAttribute('lang', /en/u);
  await expect(page.locator('[data-portfolio-hero] [data-status]')).toBeVisible();
});

test.describe('스크롤 등장', () => {
  // 목록이 한 화면에 다 들어가지 않도록 낮은 화면으로 둔다(카드 수와 글꼴에 기대지 않는다).
  test.use({ viewport: { width: 1366, height: 480 } });

  test('NOR-267 AC-8 첫 화면 아래만 대기했다가 스크롤하면 나타난다', async ({ page }) => {
    await page.goto('/blog');
    const pending = page.locator('[data-reveal="pending"]');
    await expect(pending.first()).toBeAttached();
    // 대기 중인 요소는 모두 첫 화면 아래에 있다. 이미 화면에 있던 요소는 기다리지 않는다.
    const tops = await pending.evaluateAll((nodes) =>
      nodes.map((node) => node.getBoundingClientRect().top),
    );
    for (const top of tops) expect(top).toBeGreaterThanOrEqual(480 - 1);
    const heightBefore = await page.evaluate(() => document.documentElement.scrollHeight);
    await page.evaluate(async () => {
      for (let y = 0; y <= document.documentElement.scrollHeight; y += 400) {
        window.scrollTo(0, y);
        await new Promise((resolve) => setTimeout(resolve, 60));
      }
    });
    await expect(page.locator('[data-reveal]')).toHaveCount(0, { timeout: 5000 });
    // 자리는 그대로라 문서 높이가 변하지 않는다.
    expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBe(heightBefore);
  });

  test('NOR-267 AC-8 동작 줄이기에서는 대기 상태가 없다', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/blog');
    await expect(page.locator('[data-reveal]')).toHaveCount(0);
  });

  test('NOR-267 AC-8 스크립트가 없어도 모두 보인다', async ({ browser }) => {
    const context = await browser.newContext({ javaScriptEnabled: false });
    const page = await context.newPage();
    await page.goto('/blog');
    await expect(page.locator('[data-reveal]')).toHaveCount(0);
    const opacities = await page
      .locator('article[data-morph-href]')
      .evaluateAll((nodes) => nodes.map((node) => getComputedStyle(node).opacity));
    expect(opacities.length).toBeGreaterThan(0);
    for (const opacity of opacities) expect(opacity).toBe('1');
    await context.close();
  });
});

test('NOR-267 AC-9 테마 전환은 같은 문서 View Transition 으로 바뀐다', async ({ page }) => {
  await page.addInitScript(() => {
    const calls: number[] = [];
    (window as unknown as { __vt: number[] }).__vt = calls;
    const original = document.startViewTransition?.bind(document);
    if (original) {
      document.startViewTransition = ((update: () => void) => {
        calls.push(Date.now());
        return original(update);
      }) as typeof document.startViewTransition;
    }
  });
  await page.goto('/');
  const supported = await page.evaluate(() => typeof document.startViewTransition === 'function');
  const before = await page.locator('html').evaluate((root) => root.classList.contains('dark'));
  await page.getByRole('button', { name: /모드로 전환/u }).click();
  await expect(page.locator('html')).toHaveClass(before ? /^(?!.*\bdark\b).*$/u : /\bdark\b/u);
  const calls = await page.evaluate(() => (window as unknown as { __vt: number[] }).__vt.length);
  expect(calls).toBe(supported ? 1 : 0);
});

test('NOR-275 AC-6 테마 전환 동안만 data-vt 표지가 붙고 끝나면 걷힌다', async ({ page }) => {
  await page.addInitScript(() => {
    const seen: (string | undefined)[] = [];
    (window as unknown as { __vtSeen: typeof seen }).__vtSeen = seen;
    const original = document.startViewTransition?.bind(document);
    if (original) {
      document.startViewTransition = ((update: () => void) => {
        seen.push(document.documentElement.dataset['vt']);
        return original(update);
      }) as typeof document.startViewTransition;
    }
  });
  await page.goto('/');
  const supported = await page.evaluate(() => typeof document.startViewTransition === 'function');
  await page.getByRole('button', { name: /모드로 전환/u }).click();
  await expect(page.locator('html')).not.toHaveAttribute('data-vt', /./u);
  const seen = await page.evaluate(
    () => (window as unknown as { __vtSeen: (string | undefined)[] }).__vtSeen,
  );
  expect(seen).toEqual(supported ? ['theme'] : []);
});

test('NOR-275 AC-6 테마를 연타해도 마지막 전환이 끝나기 전에 data-vt 를 걷지 않는다', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const log: (string | undefined)[] = [];
    (window as unknown as { __vtLog: typeof log }).__vtLog = log;
    const original = document.startViewTransition?.bind(document);
    if (original) {
      document.startViewTransition = ((update: () => void) => {
        const transition = original(update);
        // 컴포넌트의 정리 처리기가 먼저 돌도록 마이크로태스크를 한 번 더 넘긴 뒤 읽는다.
        void transition.finished
          .then(() => undefined)
          .then(() => log.push(document.documentElement.dataset['vt']));
        return transition;
      }) as typeof document.startViewTransition;
    }
  });
  await page.goto('/');
  const supported = await page.evaluate(() => typeof document.startViewTransition === 'function');
  test.skip(!supported, 'View Transition 을 지원하지 않는 브라우저');
  await page.evaluate(() => {
    const button = document.querySelector<HTMLButtonElement>('[data-theme-toggle]');
    button?.click();
    button?.click();
  });
  await expect(page.locator('html')).not.toHaveAttribute('data-vt', /./u);
  const log = await page.evaluate(
    () => (window as unknown as { __vtLog: (string | undefined)[] }).__vtLog,
  );
  expect(log.length).toBe(2);
  expect(log[0]).toBe('theme');
  expect(log[1]).toBeUndefined();
});

test('NOR-267 AC-9 동작 줄이기에서는 테마가 즉시 바뀐다', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() => {
    (window as unknown as { __vt: number }).__vt = 0;
    const original = document.startViewTransition?.bind(document);
    if (original) {
      document.startViewTransition = ((update: () => void) => {
        (window as unknown as { __vt: number }).__vt += 1;
        return original(update);
      }) as typeof document.startViewTransition;
    }
  });
  await page.goto('/');
  await page.getByRole('button', { name: /모드로 전환/u }).click();
  expect(await page.evaluate(() => (window as unknown as { __vt: number }).__vt)).toBe(0);
});

test('NOR-267 AC-10 검색 창은 열리고 닫힐 때 애니메이션이 걸리고 닫히면 사라진다', async ({
  page,
}) => {
  await page.goto('/');
  await page.keyboard.press('ControlOrMeta+k');
  const dialog = page.locator('[cmdk-dialog]');
  await expect(dialog).toBeAttached();
  const opening = await dialog.evaluate((node) => getComputedStyle(node).animationName);
  expect(opening).toContain('motion-fade-in');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0, { timeout: 3000 });
});

test('NOR-267 AC-10 동작 줄이기에서는 검색 창 애니메이션이 없다', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await page.keyboard.press('ControlOrMeta+k');
  const dialog = page.locator('[cmdk-dialog]');
  await expect(dialog).toBeAttached();
  expect(await dialog.evaluate((node) => getComputedStyle(node).animationName)).toBe('none');
});
