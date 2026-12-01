// NOR-263 AC-4 NOR-263 AC-5 NOR-263 AC-6 NOR-263 AC-7 NOR-263 AC-8 NOR-263 AC-9
import { expect, test, type CDPSession, type Page } from '@playwright/test';

const PATHS = ['/portfolio', '/en/portfolio', '/', '/en'];

const heroOf = (page: Page) => page.locator('[data-portfolio-hero]');

/**
 * 버튼을 `times` 번 누른 같은 틱에서 각 슬라이드의 전환 첫 키프레임 가로 이동량(px)을 읽는다.
 * 애니메이션이 끝난 뒤에 읽으면 사라지므로 클릭과 읽기를 한 번에 한다. 걸린 전환이 없으면 null.
 */
const clickOffsets = (page: Page, selector: string, times = 1) =>
  heroOf(page).evaluate(
    (hero, args) => {
      const button = hero.querySelector<HTMLButtonElement>(args.selector);
      for (let i = 0; i < args.times; i++) button?.click();
      return [...hero.querySelectorAll<HTMLElement>('[data-slide]')].map((slide) => {
        const animation = slide.getAnimations().find((item) => item.effect);
        const frame = (animation?.effect as KeyframeEffect | undefined)?.getKeyframes()[0];
        const transform = frame?.['transform'];
        if (typeof transform !== 'string') return null;
        return Number(/translateX\((-?[\d.]+)px\)/.exec(transform)?.[1] ?? NaN);
      });
    },
    { selector, times },
  );

const settled = (page: Page) =>
  expect
    .poll(() =>
      heroOf(page).evaluate((hero) =>
        [...hero.querySelectorAll<HTMLElement>('[data-slide]')].every(
          (slide) => slide.getAnimations().length === 0,
        ),
      ),
    )
    .toBe(true);

/** 화면에 보이는(불투명도가 0이 아닌) 슬라이드 수. inert 여부와 상관없이 세어 남은 인라인 스타일도 잡는다. */
const visibleCount = (page: Page) =>
  heroOf(page).evaluate(
    (hero) =>
      [...hero.querySelectorAll<HTMLElement>('[data-slide]')].filter(
        (slide) => Number(getComputedStyle(slide).opacity) > 0,
      ).length,
  );

for (const path of PATHS) {
  test.describe(path, () => {
    test(`NOR-263 AC-4 다음은 오른쪽에서, 이전은 왼쪽에서 들어온다 (${path})`, async ({ page }) => {
      await page.goto(path);
      const hero = heroOf(page);
      const count = await hero.locator('[data-slide]').count();
      expect(count).toBeGreaterThan(1);
      const forward = await clickOffsets(page, '[data-next]');
      expect(forward[1]).toBeGreaterThan(0);
      expect(forward[0]).toBe(0);
      await settled(page);
      const backward = await clickOffsets(page, '[data-prev]');
      expect(backward[0]).toBeLessThan(0);
      await settled(page);
      // 처음에서 이전은 마지막으로 돌아가며 역시 왼쪽에서 들어온다.
      const wrapped = await clickOffsets(page, '[data-prev]');
      expect(wrapped[count - 1]).toBeLessThan(0);
      await settled(page);
      await expect(hero.locator('[data-status]')).toHaveText(`${count} / ${count}`);
    });

    test(`NOR-263 AC-5 연타해도 보이는 슬라이드는 하나다 (${path})`, async ({ page }) => {
      await page.goto(path);
      const hero = heroOf(page);
      const count = await hero.locator('[data-slide]').count();
      // 연타로 새 슬라이드가 전환 도중에 대상이 돼도 한가운데서 불쑥 나타나지 않고 오른쪽에서 온다.
      const rapid = await clickOffsets(page, '[data-next]', 2);
      expect(rapid[2]).toBeGreaterThan(0);
      await settled(page);
      await hero.locator('[data-next]').evaluate((button: HTMLButtonElement) => {
        for (let i = 0; i < 3; i++) button.click();
      });
      expect(await visibleCount(page)).toBeLessThanOrEqual(2);
      await hero.locator('[data-prev]').evaluate((button: HTMLButtonElement) => {
        button.click();
        button.click();
      });
      await settled(page);
      expect(await visibleCount(page)).toBe(1);
      const expected = (((3 % count) + count) % count) + 1; // 2 + 3 - 2 = 3 칸 앞
      await expect(hero.locator('[data-status]')).toHaveText(`${expected} / ${count}`);
      await expect(hero.locator('[data-slide]:not([inert])')).toHaveCount(1);
    });

    test(`NOR-263 AC-6 전환 중에도 높이가 같고 가로 스크롤이 없다 (${path})`, async ({ page }) => {
      await page.goto(path);
      const hero = heroOf(page);
      const before = (await hero.boundingBox())?.height;
      await hero.locator('[data-next]').click();
      const during = (await hero.boundingBox())?.height;
      await settled(page);
      const after = (await hero.boundingBox())?.height;
      expect(during).toBe(before);
      expect(after).toBe(before);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
    });

    test(`NOR-263 AC-8 동작 줄이기에서는 이동 없이 페이드만 한다 (${path})`, async ({ page }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.goto(path);
      const hero = heroOf(page);
      const keyframes = await hero.evaluate((element) => {
        element.querySelector<HTMLButtonElement>('[data-next]')?.click();
        // 본문(.portfolio-hero__body)은 NOR-271 이후 애니메이션이 없다. 다시 걸리면 이 검사가 잡는다.
        return [...element.querySelectorAll('[data-slide], .portfolio-hero__body')].flatMap(
          (node) =>
            node
              .getAnimations()
              .flatMap((animation) =>
                (animation.effect as KeyframeEffect)
                  .getKeyframes()
                  .map((frame) => Object.keys(frame)),
              ),
        );
      });
      expect(keyframes.length).toBeGreaterThan(0);
      for (const keys of keyframes) expect(keys).not.toContain('transform');
      await settled(page);
      expect(await visibleCount(page)).toBe(1);
    });

    test(`NOR-263 AC-9 진행 막대는 자동 넘김 중에만 움직이고 방향키로 넘어간다 (${path})`, async ({
      page,
    }) => {
      await page.goto(path);
      const hero = heroOf(page);
      const bar = hero.locator('[data-progress] > span');
      const running = () => bar.evaluate((span) => span.getAnimations().length);
      await page.mouse.move(0, 0);
      expect(await running()).toBe(1);
      await hero.hover();
      expect(await running()).toBe(0);
      await page.mouse.move(0, 0);
      expect(await running()).toBe(1);
      await hero.locator('[data-pause]').click();
      await page.mouse.move(0, 0);
      expect(await running()).toBe(0);
      await hero.locator('[data-pause]').click();
      await page.mouse.move(0, 0);
      await page.locator('h1').click();
      await page.mouse.move(0, 0);
      expect(await running()).toBe(1);
      await hero.locator('[data-next]').focus();
      expect(await running()).toBe(0);
      const count = await hero.locator('[data-slide]').count();
      await page.keyboard.press('ArrowRight');
      await expect(hero.locator('[data-status]')).toHaveText(`2 / ${count}`);
      await page.keyboard.press('ArrowLeft');
      await expect(hero.locator('[data-status]')).toHaveText(`1 / ${count}`);
    });
  });
}

test.describe('스와이프', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  /** 터치 입력은 같은 CDP 세션에서 이어 보내야 한 번의 끌기로 인정된다. */
  let session: CDPSession;
  test.beforeEach(async ({ page }) => {
    session = await page.context().newCDPSession(page);
  });
  const touch = async (
    _page: Page,
    type: 'touchStart' | 'touchMove' | 'touchEnd',
    x: number,
    y: number,
  ) => {
    await session.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: type === 'touchEnd' ? [] : [{ x, y }],
    });
  };

  for (const path of ['/portfolio', '/']) {
    test(`NOR-263 AC-7 손가락을 따라 움직이고 충분히 끌면 넘어간다 (${path})`, async ({ page }) => {
      await page.goto(path);
      const hero = heroOf(page);
      const count = await hero.locator('[data-slide]').count();
      const box = await hero.locator('[data-viewport]').boundingBox();
      if (!box) throw new Error('viewport box missing');
      const y = box.y + Math.min(box.height / 2, 60);
      const startX = box.x + box.width * 0.8;
      await touch(page, 'touchStart', startX, y);
      for (const step of [-20, -60, -120]) await touch(page, 'touchMove', startX + step, y);
      const offsetOfSlide = (slideIndex: number) =>
        hero
          .locator('[data-slide]')
          .nth(slideIndex)
          .evaluate((slide) => new DOMMatrixReadOnly(getComputedStyle(slide).transform).m41);
      await expect.poll(() => offsetOfSlide(0)).toBeLessThan(-100);
      expect(await offsetOfSlide(1)).toBeGreaterThan(0);
      await touch(page, 'touchEnd', startX - 120, y);
      await expect(hero.locator('[data-status]')).toHaveText(`2 / ${count}`);
      await settled(page);
      expect(await visibleCount(page)).toBe(1);

      // 모자라게 끌면 제자리로 돌아온다.
      await touch(page, 'touchStart', startX, y);
      for (const step of [9, 12, 15]) await touch(page, 'touchMove', startX + step, y);
      await touch(page, 'touchEnd', startX + 15, y);
      await settled(page);
      await expect(hero.locator('[data-status]')).toHaveText(`2 / ${count}`);
      expect(await visibleCount(page)).toBe(1);

      // 오른쪽으로 끌면 이전이다.
      await touch(page, 'touchStart', startX - 100, y);
      for (const step of [30, 80, 150]) await touch(page, 'touchMove', startX - 100 + step, y);
      await touch(page, 'touchEnd', startX + 50, y);
      await expect(hero.locator('[data-status]')).toHaveText(`1 / ${count}`);
      await settled(page);
      expect(await visibleCount(page)).toBe(1);
    });
  }
});

/** 정지 상태: 보이는 슬라이드 하나, 본문 불투명, 인라인 스타일과 애니메이션 없음. */
const expectClean = async (page: Page) => {
  const state = await heroOf(page).evaluate((hero) =>
    [...hero.querySelectorAll<HTMLElement>('[data-slide]')].map((slide) => {
      const body = slide.querySelector<HTMLElement>('.portfolio-hero__body');
      return {
        visible: Number(getComputedStyle(slide).opacity) > 0,
        opacity: body ? getComputedStyle(body).opacity : '1',
        height: body ? body.getBoundingClientRect().height : 0,
        animations: slide.getAnimations({ subtree: true }).length,
        inline: slide.getAttribute('style') ?? '',
      };
    }),
  );
  const shown = state.filter((slide) => slide.visible);
  expect(shown).toHaveLength(1);
  expect(shown[0]?.opacity).toBe('1');
  expect(shown[0]?.height).toBeGreaterThan(20);
  for (const slide of state) {
    expect(slide.animations).toBe(0);
    expect(slide.inline).toBe('');
  }
};

for (const path of ['/portfolio', '/']) {
  test.describe(`본문 방어 ${path}`, () => {
    test(`NOR-265 AC-2 전환 중 애니메이션이 멈춰도 본문이 비지 않는다 (${path})`, async ({
      page,
    }) => {
      await page.goto(path);
      const hero = heroOf(page);
      // 클릭과 같은 틱에 모든 애니메이션을 시작 상태에서 멈춰 타임라인 정지를 흉내 낸다.
      await hero.evaluate((element) => {
        element.querySelector<HTMLButtonElement>('[data-next]')?.click();
        for (const node of element.querySelectorAll('[data-slide], .portfolio-hero__body')) {
          for (const animation of node.getAnimations()) {
            animation.pause();
            animation.currentTime = 0;
          }
        }
      });
      await expect.poll(() => visibleCount(page), { timeout: 3000 }).toBe(1);
      await expectClean(page);
    });

    test(`NOR-265 AC-3 연타와 자동 넘김을 길게 반복해도 정지 상태가 깨끗하다 (${path})`, async ({
      page,
    }) => {
      test.setTimeout(90_000);
      await page.goto(path);
      const hero = heroOf(page);
      await page.mouse.move(0, 0);
      for (let round = 0; round < 8; round++) {
        const burst = 1 + (round % 4);
        for (let i = 0; i < burst; i++) {
          await hero.locator(round % 3 === 0 ? '[data-prev]' : '[data-next]').click();
          await page.waitForTimeout(40 + ((i * 130) % 380));
        }
        await expect.poll(() => visibleCount(page), { timeout: 3000 }).toBe(1);
        await page.waitForTimeout(900);
        await expectClean(page);
      }
      // 포커스를 캐러셀 밖으로 옮겨 자동 넘김이 도는 동안 세 번 지켜본다.
      await page.locator('h1').click();
      await page.mouse.move(0, 0);
      for (let i = 0; i < 3; i++) {
        const before = await hero.locator('[data-status]').textContent();
        await expect(hero.locator('[data-status]')).not.toHaveText(before ?? '', {
          timeout: 10_000,
        });
        await page.waitForTimeout(600);
        await expectClean(page);
      }
    });

    test(`NOR-265 AC-4 전환 도중 탭이 숨었다 돌아와도 정지 상태가 깨끗하다 (${path})`, async ({
      page,
    }) => {
      await page.goto(path);
      const hero = heroOf(page);
      for (let i = 0; i < 3; i++) {
        await hero.locator('[data-next]').click();
        await page.evaluate(() => {
          Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
          document.dispatchEvent(new Event('visibilitychange'));
        });
        await page.waitForTimeout(150);
        await page.evaluate(() => {
          Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
          document.dispatchEvent(new Event('visibilitychange'));
        });
        await page.waitForTimeout(100);
        await expectClean(page);
      }
    });
  });
}
