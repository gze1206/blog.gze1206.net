// NOR-267 AC-6 NOR-267 AC-7 NOR-267 AC-8 NOR-267 AC-9 NOR-267 AC-10 NOR-275 AC-6
// NOR-278 AC-9 NOR-278 AC-10 NOR-278 AC-11
import { expect, test, type Page } from '@playwright/test';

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

  /** 스크롤 위치를 즉시 옮기고 두 프레임 기다려 관찰자 처리가 반영되게 한다. */
  const scrollTo = (page: Page, top: number) =>
    page.evaluate(async (y) => {
      window.scrollTo({ top: y, behavior: 'instant' });
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      );
    }, top);

  test('GH-230 AC-7 첫 화면 아래 요소는 숨은 채 대기하다가 닿으면 나타나고 흔적이 남지 않는다', async ({
    page,
  }) => {
    await page.goto('/blog');
    const pending = page.locator('[data-reveal="pending"]');
    await expect(pending.first()).toBeAttached();
    const heightBefore = await page.evaluate(() => document.documentElement.scrollHeight);
    // 대기 중인 요소는 모두 첫 화면 아래에 있고, 보이지 않으며 밀려나 있다.
    const states = await pending.evaluateAll((nodes) =>
      nodes.map((node) => ({
        top: node.getBoundingClientRect().top,
        opacity: getComputedStyle(node).opacity,
        transform: getComputedStyle(node).transform,
        kind: node.getAttribute('data-reveal-kind'),
      })),
    );
    for (const state of states) {
      expect(state.top).toBeGreaterThanOrEqual(480 - 1);
      expect(state.opacity).toBe('0');
      expect(state.transform).not.toBe('none');
      expect(state.kind).toMatch(/^(up|left|right|scale)$/u);
    }
    // 목록 카드는 아래에서 위로 올라온다(이동량이 토큰과 같다).
    const card = page.locator('article[data-morph-href][data-reveal="pending"]').first();
    await expect(card).toBeAttached();
    expect(
      await card.evaluate((node) => new DOMMatrixReadOnly(getComputedStyle(node).transform).f),
    ).toBe(32);
    // 천천히 끝까지 내리면 모두 풀린다. 끝난 요소에는 속성·지연·진행 중 애니메이션이 남지 않는다.
    await page.evaluate(async () => {
      for (let y = 0; y <= document.documentElement.scrollHeight; y += 200) {
        window.scrollTo({ top: y, behavior: 'instant' });
        await new Promise((resolve) => setTimeout(resolve, 80));
      }
    });
    await expect(page.locator('[data-reveal]')).toHaveCount(0, { timeout: 5000 });
    const leftovers = await page.evaluate(() => ({
      delayed: document.querySelectorAll('[style*="--reveal-delay"]').length,
      kinds: document.querySelectorAll('[data-reveal-kind]').length,
      animations: document.getAnimations().filter((animation) => animation.playState !== 'idle')
        .length,
    }));
    expect(leftovers.delayed).toBe(0);
    expect(leftovers.kinds).toBe(0);
    expect(
      await page
        .locator('article[data-morph-href]')
        .evaluateAll((nodes) =>
          nodes.map((node) => [getComputedStyle(node).opacity, getComputedStyle(node).transform]),
        ),
    ).toEqual(
      Array.from({ length: await page.locator('article[data-morph-href]').count() }, () => [
        '1',
        'none',
      ]),
    );
    expect(leftovers.animations).toBe(0);
    // 자리는 그대로라 문서 높이가 변하지 않는다.
    expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBe(heightBefore);
  });

  test('GH-230 AC-7 글 본문 블록과 상세 화면 요소가 종류별로 대기한다', async ({ page }) => {
    await page.goto('/blog');
    const href = await page
      .locator('article[data-morph-href]')
      .first()
      .getAttribute('data-morph-href');
    await page.goto(href ?? '/blog');
    const kinds = await page
      .locator('[data-reveal-kind]')
      .evaluateAll((nodes) => [
        ...new Set(nodes.map((node) => node.getAttribute('data-reveal-kind'))),
      ]);
    expect(kinds).toContain('up');
    // 본문 위쪽(첫 화면 안)은 기다리지 않는다.
    const head = await page
      .locator('.post-body')
      .evaluate((node) => node.querySelector('[data-reveal]') === node.firstElementChild);
    expect(head).toBe(false);
    await page.goto('/portfolio');
    const detail = await page.locator('.portfolio-list a').first().getAttribute('href');
    await page.goto(detail ?? '/portfolio');
    await expect(page.locator('[data-reveal]').first()).toBeAttached();
    const detailKinds = await page
      .locator('[data-reveal-kind]')
      .evaluateAll((nodes) => [
        ...new Set(nodes.map((node) => node.getAttribute('data-reveal-kind'))),
      ]);
    expect(detailKinds).toContain('up');
  });

  test('GH-230 AC-8 GH-234 AC-5 한 번에 닿은 카드는 순서대로 어긋나게 등장하고 점프로 지나친 요소는 기다리지 않는다', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1366, height: 600 });
    await page.goto('/blog');
    await expect(page.locator('[data-reveal="pending"]').first()).toBeAttached();
    // 첫 대기 카드가 화면 아래쪽 띠 안(위에서 310px)에 오도록 한 번에 점프한다. 띠 안의 카드들이 같은 묶음으로 닿는다.
    const firstTop = await page
      .locator('article[data-morph-href][data-reveal="pending"]')
      .first()
      .evaluate((node) => node.getBoundingClientRect().top + scrollY);
    await scrollTo(page, firstTop - 310);
    const delays = await page.evaluate(() =>
      [
        ...document.querySelectorAll<HTMLElement>('[data-reveal="in"][style*="--reveal-delay"]'),
      ].map((node) => parseFloat(node.style.getPropertyValue('--reveal-delay'))),
    );
    expect(delays.length).toBeGreaterThanOrEqual(2);
    for (let i = 1; i < delays.length; i++) {
      expect(delays[i]).toBeGreaterThan(delays[i - 1] ?? 0);
    }
    // GH-234: 지연은 6번째까지만 늘고 최대 350ms 다.
    expect(Math.max(...delays)).toBeLessThanOrEqual(350);
    // 끝까지 점프하면 화면 안에 든 요소는 지연·전환 없이 곧 보인다.
    await scrollTo(page, await page.evaluate(() => document.documentElement.scrollHeight));
    await expect
      .poll(
        () =>
          page.locator('[data-reveal="pending"]').evaluateAll(
            (nodes) =>
              nodes.filter((node) => {
                const rect = node.getBoundingClientRect();
                return rect.top < innerHeight * 0.5 && rect.bottom > 0;
              }).length,
          ),
        { timeout: 500 },
      )
      .toBe(0);
  });

  test('GH-234 AC-4 긴 글의 문단·목록·코드·표는 개별로 대기하지 않고 동시에 움직이는 요소가 적다', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.goto('/blog/c-9-0-record-type');
    await expect(page.locator('[data-reveal="pending"]').first()).toBeAttached();
    const stats = await page.evaluate(() => {
      const small =
        ':is(.post-body, .post-body > article) :is(p, li, pre, table, blockquote, h3, h4)';
      const tagged = [...document.querySelectorAll<HTMLElement>('[data-reveal]')];
      const tops = tagged
        .map((node) => node.getBoundingClientRect().top + scrollY)
        .sort((a, b) => a - b);
      const perScreen = Math.max(
        ...tops.map(
          (top) => tops.filter((other) => other >= top && other < top + innerHeight).length,
        ),
      );
      return {
        total: tagged.length,
        perScreen,
        smallTagged: tagged.filter((node) => node.matches(small)).length,
      };
    });
    expect(stats.smallTagged).toBe(0);
    expect(stats.total).toBeLessThanOrEqual(10);
    expect(stats.perScreen).toBeLessThanOrEqual(4);
  });

  test('GH-230 AC-9 동작 줄이기에서는 속성이 붙지 않고 모두 보인다', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/blog');
    await expect(page.locator('[data-reveal]')).toHaveCount(0);
    const states = await page
      .locator('article[data-morph-href]')
      .evaluateAll((nodes) =>
        nodes.map((node) => [getComputedStyle(node).opacity, getComputedStyle(node).transform]),
      );
    expect(states.length).toBeGreaterThan(0);
    for (const [opacity, transform] of states) {
      expect(opacity).toBe('1');
      expect(transform).toBe('none');
    }
  });

  test('GH-230 AC-9 관찰자가 없는 브라우저에서도 아무것도 숨기지 않는다', async ({ page }) => {
    await page.addInitScript(() => {
      Reflect.deleteProperty(window, 'IntersectionObserver');
    });
    await page.goto('/blog');
    await expect(page.locator('article[data-morph-href]').first()).toBeVisible();
    await expect(page.locator('[data-reveal]')).toHaveCount(0);
  });

  test('GH-230 AC-9 스크립트가 없어도 스크롤해서 닿으면 모두 보인다', async ({ browser }) => {
    const context = await browser.newContext({
      javaScriptEnabled: false,
      viewport: { width: 1366, height: 480 },
    });
    const page = await context.newPage();
    await page.goto('/blog');
    await expect(page.locator('[data-reveal]')).toHaveCount(0);
    const articles = page.locator('article[data-morph-href]');
    expect(await articles.count()).toBeGreaterThan(0);
    for (const article of await articles.all()) {
      await article.evaluate((node) =>
        node.scrollIntoView({ block: 'center', behavior: 'instant' }),
      );
      expect(await article.evaluate((node) => getComputedStyle(node).opacity)).toBe('1');
    }
    await context.close();
  });

  test('GH-230 AC-6 캐러셀 안은 대상이 아니다', async ({ page }) => {
    await page.goto('/portfolio');
    expect(await page.locator('[data-portfolio-hero] [data-reveal]').count()).toBe(0);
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
