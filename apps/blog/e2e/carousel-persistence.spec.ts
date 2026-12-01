// NOR-271 AC-3 NOR-271 AC-4 NOR-271 AC-5
import { expect, test, type CDPSession, type Page } from '@playwright/test';

/**
 * 운영에서 캐러셀 본문이 비던 현상(보이는 슬라이드 안의 본문이 계산된 visibility: hidden 으로 고착)을
 * 재현하는 시나리오들이다. 모두 "정지 상태에서 보이는 슬라이드 하나의 본문이 보인다"를 확인한다.
 */

test.describe.configure({ timeout: 90_000 });

const PATHS = ['/', '/portfolio'];

interface Reading {
  active: number;
  slideOpacity: number;
  slideVisibility: string;
  /** 보이는 슬라이드의 링크 중심을 눌렀을 때 그 링크가 맞는가(pointer-events 고착 확인). */
  linkReachable: boolean;
  bodyVisibility: string;
  bodyOpacity: number;
  bodyHeight: number;
  textLength: number;
}

/** 정지 상태에서 보이는(비 inert) 슬라이드의 본문 상태를 읽는다. */
const read = (page: Page): Promise<Reading[]> =>
  page.locator('[data-portfolio-hero]').evaluateAll((heroes) =>
    heroes.map((hero) => {
      const active = [...hero.querySelectorAll<HTMLElement>('[data-slide]')].filter(
        (slide) => !slide.inert,
      );
      const body = active[0]?.querySelector<HTMLElement>('.portfolio-hero__body');
      const style = body ? getComputedStyle(body) : undefined;
      const link = active[0]?.querySelector<HTMLElement>('a.home-text-link');
      const box = link?.getBoundingClientRect();
      const hit =
        box && box.width > 0
          ? document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)
          : null;
      return {
        active: active.length,
        slideOpacity: active[0] ? Number(getComputedStyle(active[0]).opacity) : 0,
        slideVisibility: active[0] ? getComputedStyle(active[0]).visibility : 'missing',
        linkReachable: hit !== null && link != null && link.contains(hit),
        bodyVisibility: style?.visibility ?? 'missing',
        bodyOpacity: style ? Number(style.opacity) : 0,
        bodyHeight: body?.getBoundingClientRect().height ?? 0,
        textLength: body?.textContent?.trim().length ?? 0,
      };
    }),
  );

/** 전환이 끝나길 기다린 뒤(애니메이션이 없을 때까지) 본문이 보이는지 확인한다. */
const expectBodyShown = async (page: Page, label: string) => {
  await expect
    .poll(
      () =>
        page.evaluate(() =>
          [...document.querySelectorAll<HTMLElement>('[data-slide]')].some(
            (slide) => slide.getAnimations({ subtree: true }).length > 0,
          ),
        ),
      { message: `${label}: 전환이 끝나지 않았다` },
    )
    .toBe(false);
  // 페이지·테마 전환의 View Transition 오버레이가 잠깐 히트 테스트를 가로챌 수 있으므로 재시도한다.
  // 고착이면 재시도해도 계속 실패한다.
  await expect
    .poll(async () => (await read(page)).every((reading) => reading.linkReachable), {
      message: `${label}: 링크를 누를 수 있다`,
      timeout: 8000,
    })
    .toBe(true);
  const readings = await read(page);
  expect(readings.length, label).toBeGreaterThan(0);
  for (const reading of readings) {
    expect(reading.active, `${label}: 보이는 슬라이드 수`).toBe(1);
    expect(reading.slideOpacity, `${label}: 슬라이드 opacity`).toBe(1);
    expect(reading.slideVisibility, `${label}: 슬라이드 visibility`).toBe('visible');
    expect(reading.bodyVisibility, `${label}: 본문 visibility`).toBe('visible');
    expect(reading.bodyOpacity, `${label}: 본문 opacity`).toBe(1);
    expect(reading.bodyHeight, `${label}: 본문 높이`).toBeGreaterThan(20);
    expect(reading.textLength, `${label}: 본문 글자`).toBeGreaterThan(0);
  }
};

const next = (page: Page) => page.locator('[data-portfolio-hero] [data-next]').first();
const idle = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * 눌러서 연속 전환한다. 사이 간격은 전환(400ms)보다 짧아 연타가 겹친다. 고착은 특정 슬라이드에서
 * 간헐적으로 나타나므로 끝에서만 보지 않고 중간에도 전환이 끝날 때마다 본문을 확인한다.
 */
const soak = async (page: Page, times: number, gap: number, check = 4) => {
  for (let i = 0; i < times; i++) {
    await next(page).click();
    await idle(gap);
    if (i % check === check - 1) {
      await idle(450);
      await expectBodyShown(page, `연속 ${i + 1}번째`);
    }
  }
  await expectBodyShown(page, `연속 ${times}회`);
};

for (const path of PATHS) {
  test.describe(`NOR-271 ${path}`, () => {
    test(`NOR-271 AC-3 연속 전환 80회 뒤에도 본문이 보인다 (${path})`, async ({ page }) => {
      test.setTimeout(90_000);
      await page.goto(path);
      await page.locator('[data-portfolio-hero]').first().hover();
      await soak(page, 80, 180);
    });

    test(`NOR-271 AC-3 자동 넘김으로 두 바퀴를 돌아도 본문이 보인다 (${path})`, async ({
      page,
    }) => {
      test.setTimeout(120_000);
      await page.goto(path);
      const count = await page.locator('[data-portfolio-hero] [data-slide]').count();
      await expectBodyShown(page, '처음');
      // 자동 넘김은 7초 간격이다. 한 바퀴 + 첫 슬라이드 이후까지 지켜본다.
      // 홈은 두 번째 바퀴까지, 포트폴리오는 세 번 넘어가는 것까지 본다(시간 절약).
      const steps = path === '/' ? count + 2 : 3;
      for (let step = 0; step < steps; step++) {
        await page.waitForFunction(
          (previous) =>
            document.querySelector('[data-portfolio-hero] [data-status]')?.textContent !== previous,
          await page.locator('[data-portfolio-hero] [data-status]').first().textContent(),
          { timeout: 12_000 },
        );
        await expectBodyShown(page, `자동 ${step + 1}번째`);
      }
    });

    test(`NOR-271 AC-4 탭을 숨겼다 돌아와도 본문이 보인다 (${path})`, async ({ page }) => {
      await page.goto(path);
      await page.locator('[data-portfolio-hero]').first().hover();
      await soak(page, 60, 130);
      const cdp: CDPSession = await page.context().newCDPSession(page);
      await cdp.send('Page.enable');
      // 숨김과 창 최소화는 모두 문서가 숨겨지고 타이머가 제한되는 상황이다.
      await page.evaluate(() => {
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
        document.dispatchEvent(new Event('visibilitychange'));
      });
      await next(page).click();
      await cdp.send('Page.setWebLifecycleState', { state: 'frozen' });
      await idle(1500);
      await cdp.send('Page.setWebLifecycleState', { state: 'active' });
      await page.evaluate(() => {
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
        document.dispatchEvent(new Event('visibilitychange'));
      });
      await expectBodyShown(page, '숨김 뒤 복귀');
      await soak(page, 10, 200);
    });

    test(`NOR-271 AC-4 화면 밖에서 넘어간 뒤 돌아와도 본문이 보인다 (${path})`, async ({
      page,
    }) => {
      await page.goto(path);
      await page.locator('[data-portfolio-hero]').first().hover();
      await soak(page, 60, 130);
      await page.mouse.move(2, 2);
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await next(page).evaluate((button: HTMLButtonElement) => {
        for (let i = 0; i < 4; i++) button.click();
      });
      await idle(1200);
      await page.evaluate(() => window.scrollTo(0, 0));
      await expectBodyShown(page, '스크롤 복귀');
    });

    test(`NOR-271 AC-4 CPU 스로틀링에서도 본문이 보인다 (${path})`, async ({ page }) => {
      test.setTimeout(120_000);
      await page.goto(path);
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: 6 });
      await page.locator('[data-portfolio-hero]').first().hover();
      await soak(page, 60, 200);
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
      await expectBodyShown(page, '스로틀 해제');
    });

    test(`NOR-271 AC-4 상세에 갔다 뒤로·앞으로 가도 본문이 보인다 (${path})`, async ({ page }) => {
      await page.goto(path);
      await page.locator('[data-portfolio-hero]').first().hover();
      await soak(page, 60, 130);
      await page.locator('[data-slide]:not([inert]) a.home-text-link').first().click();
      await page.waitForURL(/\/portfolio\/[^/]+\/?$/u);
      await page.goBack();
      await page.waitForURL((url) => url.pathname === path || url.pathname === `${path}/`);
      await expectBodyShown(page, '뒤로');
      await page.goForward();
      await page.waitForURL(/\/portfolio\/[^/]+\/?$/u);
      await page.goBack();
      await expectBodyShown(page, '앞으로 뒤 다시 뒤로');
      await page.locator('[data-portfolio-hero]').first().hover();
      await soak(page, 60, 130);
    });
  });
}

test('NOR-271 AC-4 언어·테마를 바꾸고 여러 페이지를 오가도 본문이 보인다', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto('/');
  await page.locator('[data-portfolio-hero]').first().hover();
  await soak(page, 60, 130);
  await page.getByRole('button', { name: /모드로 전환/u }).click();
  await expectBodyShown(page, '테마 전환');
  await page.getByRole('banner').getByRole('link', { name: 'English', exact: true }).click();
  await page.waitForURL(/\/en\/?$/u);
  await expectBodyShown(page, '영어 홈');
  await page.locator('[data-portfolio-hero]').first().hover();
  await soak(page, 60, 130);
  // 새로고침 없이 같은 탭에서 여러 페이지를 지나 홈으로 돌아온다.
  for (const link of ['Portfolio', 'About', 'Blog']) {
    await page
      .getByRole('navigation', { name: 'Main' })
      .getByRole('link', { name: link, exact: true })
      .click();
    await page.waitForLoadState('load');
  }
  // 새로고침 없이 로고(홈 링크)로 돌아온다. 같은 문서에서 스크립트가 다시 초기화되는 경로다.
  await page.getByRole('banner').getByRole('link').first().click();
  await page.waitForLoadState('load');
  await expectBodyShown(page, '이동 뒤 홈');
  await page.getByRole('button', { name: /(모드로 전환|Switch to)/u }).click();
  await page.locator('[data-portfolio-hero]').first().hover();
  await soak(page, 60, 130);
});

test.describe('NOR-271 AC-5 진단 모드', () => {
  test('NOR-271 AC-5 ?debug=carousel 이면 진단 패널이 슬라이드마다 행을 보여 준다', async ({
    page,
  }) => {
    await page.goto('/?debug=carousel');
    const panel = page.locator('[data-carousel-debug]');
    await expect(panel).toBeVisible();
    const slides = await page.locator('[data-portfolio-hero] [data-slide]').count();
    await expect(panel).toContainText('[hero 0]');
    await expect(panel).toContainText(`#${slides} `);
    await expect(panel).toContainText(/문제: (없음|.+)/u);
    await expect(panel).toContainText('UA:');
  });

  test('NOR-271 AC-5 주소에 없으면 패널이 없다', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('[data-portfolio-hero]').first()).toBeVisible();
    await expect(page.locator('[data-carousel-debug]')).toHaveCount(0);
  });
});
