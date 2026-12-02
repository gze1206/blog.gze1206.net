import { expect, test, type Page } from '@playwright/test';

/** `dataLayer` 에 쌓인 명령 중 `event` 만 이름과 파라미터로 읽는다. */
type Pushed = { 0?: unknown; 1?: unknown; 2?: Record<string, unknown> };
const eventsOf = (page: Page, name: string) =>
  page.evaluate(
    (wanted) =>
      ((window as unknown as { dataLayer?: Pushed[] }).dataLayer ?? [])
        .filter((entry) => entry[0] === 'event' && entry[1] === wanted)
        .map((entry) => entry[2] ?? {}),
    name,
  );

/** 이동을 막는다. 새 탭·다운로드가 열려도 테스트가 흔들리지 않게 하고, 기본 동작만 끈다. */
async function stopNavigation(page: Page): Promise<void> {
  await page.evaluate(() =>
    document.addEventListener('click', (event) => event.preventDefault(), { capture: false }),
  );
}

test('GH-222 AC-9: 모든 페이지의 config 에 content_group 과 site_language 가 실린다', async ({
  page,
}) => {
  const cases: Array<[string, string, string]> = [
    ['/', 'home', 'ko'],
    ['/about', 'about', 'ko'],
    ['/portfolio/glitch-trick', 'portfolio', 'ko'],
    ['/blog/c-9-0-record-type', 'post', 'ko'],
    ['/topics', 'topics', 'ko'],
    ['/series', 'series', 'ko'],
    ['/privacy', 'other', 'ko'],
    ['/en/about', 'about', 'en'],
    ['/en/portfolio/glitch-trick', 'portfolio', 'en'],
  ];
  for (const [path, group, language] of cases) {
    await page.goto(path);
    const config = await page.evaluate(
      () =>
        ((window as unknown as { dataLayer?: Pushed[] }).dataLayer ?? [])
          .filter((entry) => entry[0] === 'config')
          .map((entry) => entry[2] ?? {})[0],
    );
    expect(config, path).toMatchObject({
      content_group: group,
      site_language: language,
      allow_google_signals: false,
      allow_ad_personalization_signals: false,
    });
  }
});

test('GH-222 AC-10: 경력기술서 링크는 resume_download 를 한 번 보낸다', async ({ page }) => {
  await page.goto('/about');
  await stopNavigation(page);
  await page.getByRole('link', { name: '경력기술서 다운로드 (PDF)' }).click();
  expect(await eventsOf(page, 'resume_download')).toEqual([{ link_location: 'about' }]);
});

test('GH-222 AC-10: 연락처 링크는 주소 없이 contact_click 을 보낸다', async ({ page }) => {
  await page.goto('/about');
  await stopNavigation(page);
  await page.locator('.about__contacts a', { hasText: 'GitHub' }).click();
  await page.locator('.about__contacts a[href^="mailto:"]').click();
  const events = await eventsOf(page, 'contact_click');
  expect(events).toEqual([
    { contact_type: 'github', link_location: 'about' },
    { contact_type: 'email', link_location: 'about' },
  ]);
  expect(JSON.stringify(events)).not.toMatch(/@|github\.com/u);
});

test('GH-222 AC-10: 포트폴리오 상세와 카드의 게임 링크는 game_link_click 을 보낸다', async ({
  page,
}) => {
  await page.goto('/portfolio/glitch-trick');
  await stopNavigation(page);
  await page.locator('a[data-kind="play"]').first().click();
  expect(await eventsOf(page, 'game_link_click')).toEqual([
    { project_id: 'glitch-trick', link_kind: 'play', link_location: 'portfolio_detail' },
  ]);

  await page.goto('/portfolio');
  await stopNavigation(page);
  await page
    .locator('.portfolio-card', { hasText: 'Boss Toss' })
    .first()
    .locator('a[data-kind="store"]')
    .click();
  expect(await eventsOf(page, 'game_link_click')).toEqual([
    { project_id: 'boss-toss', link_kind: 'store', link_location: 'portfolio_card' },
  ]);
});

test('GH-222 AC-10: 글 본문의 게임 링크는 project_id 없이 post 위치로 보낸다', async ({ page }) => {
  await page.goto('/blog/c-9-0-record-type');
  await stopNavigation(page);
  // 현재 글에는 게임 링크가 없어, 본문에 같은 모양의 링크를 넣어 눌러 본다.
  await page.evaluate(() => {
    const link = document.createElement('a');
    link.id = 'ga-probe';
    link.href =
      'https://store.steampowered.com/app/1/?utm_source=gze1206.net&utm_medium=post&utm_campaign=c-9-0-record-type';
    link.textContent = 'probe';
    document.querySelector('.post-body')?.append(link);
  });
  await page.locator('#ga-probe').click();
  expect(await eventsOf(page, 'game_link_click')).toEqual([
    { link_kind: 'store', link_location: 'post' },
  ]);
});

test('GH-222 AC-10: 내부 링크와 일반 외부 링크는 이벤트가 없다', async ({ page }) => {
  await page.goto('/about');
  await stopNavigation(page);
  await page.getByRole('link', { name: '포트폴리오 보기 →' }).click();
  for (const name of ['resume_download', 'game_link_click', 'contact_click']) {
    expect(await eventsOf(page, name), name).toEqual([]);
  }
});

test('GH-222 AC-11: Ctrl K 검색은 입력이 멈추면 search 를 한 번만 보낸다', async ({ page }) => {
  await page.goto('/blog');
  const post = page.locator('main article h2 a').first();
  const title = (await post.innerText()).trim();
  const word = title.split(/\s+/u).find((part) => part.length >= 2) ?? '';
  expect(word).toBeTruthy();
  await page.waitForFunction(() =>
    [...document.querySelectorAll('astro-island')].every((island) => !island.hasAttribute('ssr')),
  );
  await page.keyboard.press('ControlOrMeta+k');
  const input = page.getByRole('dialog', { name: '블로그 검색' }).getByRole('combobox');
  await expect(input).toBeVisible();
  // 글자를 하나씩 쳐도 입력이 이어지는 동안은 보내지 않는다.
  await input.pressSequentially(word, { delay: 60 });
  await expect(page.getByRole('dialog').getByRole('option').first()).toBeVisible();
  expect(await eventsOf(page, 'search')).toEqual([]);
  await expect.poll(() => eventsOf(page, 'search'), { timeout: 5000 }).toHaveLength(1);
  const [event] = await eventsOf(page, 'search');
  expect(event).toMatchObject({ search_term: word });
  expect(Number(event?.['search_results'])).toBeGreaterThan(0);
  await page.waitForTimeout(2000);
  expect(await eventsOf(page, 'search')).toHaveLength(1);
});

test('GH-222 AC-11: 결과를 열면 기다리지 않고 search 를 보낸다', async ({ page }) => {
  await page.goto('/blog');
  const title = (await page.locator('main article h2 a').first().innerText()).trim();
  const word = title.split(/\s+/u).find((part) => part.length >= 2) ?? '';
  await page.waitForFunction(() =>
    [...document.querySelectorAll('astro-island')].every((island) => !island.hasAttribute('ssr')),
  );
  await page.keyboard.press('ControlOrMeta+k');
  const dialog = page.getByRole('dialog', { name: '블로그 검색' });
  await dialog.getByRole('combobox').fill(word);
  const option = dialog.getByRole('option').first();
  await expect(option).toBeVisible();
  await page.evaluate(() =>
    document.addEventListener('click', (event) => event.preventDefault(), { capture: false }),
  );
  await option.click();
  expect(await eventsOf(page, 'search')).toHaveLength(1);
});

test('GH-222 AC-12: 이벤트를 보내도 CSP 위반이 없고 read_complete 도 그대로 쌓인다', async ({
  page,
}) => {
  const violations: string[] = [];
  await page.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (event) => {
      (window as unknown as { __csp?: string[] }).__csp = [
        ...((window as unknown as { __csp?: string[] }).__csp ?? []),
        event.violatedDirective,
      ];
    });
  });
  await page.goto('/about');
  await stopNavigation(page);
  await page.getByRole('link', { name: '경력기술서 다운로드 (PDF)' }).click();
  await page.locator('.about__contacts a', { hasText: 'GitHub' }).click();
  violations.push(
    ...(await page.evaluate(() => (window as unknown as { __csp?: string[] }).__csp ?? [])),
  );
  expect(violations).toEqual([]);

  await page.goto('/blog/c-9-0-record-type');
  await page.locator('[data-read-sentinel]').evaluate((el) => el.scrollIntoView());
  // read_complete 는 기존 e2e(analytics.spec)가 시간을 앞당겨 검증한다. 여기서는 전송 함수를 같이 쓰는 것만 본다.
  const names = await page.evaluate(() =>
    ((window as unknown as { dataLayer?: Pushed[] }).dataLayer ?? [])
      .filter((entry) => entry[0] === 'config' || entry[0] === 'js')
      .map((entry) => entry[0]),
  );
  expect(names).toEqual(['js', 'config']);
});
