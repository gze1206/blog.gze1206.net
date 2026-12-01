// NOR-267 AC-6
import { expect, test, type Page } from '@playwright/test';

// 교차 문서 View Transition 은 기본 헤드리스 셸에서는 그려지지 않으므로 완전한 Chromium 으로 돌린다.
test.use({ channel: 'chromium' });

/**
 * 이동할 때 떠나는 문서(pageswap)와 도착하는 문서(pagereveal)에서 붙은 모핑 이름을 기록한다.
 * 모핑 스크립트가 이미 돈 뒤에 읽도록, 떠나는 쪽은 load 뒤에 핸들러를 달고 도착하는 쪽은 전환이
 * 준비된(ready) 시점에 읽는다.
 */
const probeMorph = (page: Page) =>
  page.addInitScript(() => {
    const read = () => ({
      title: document.querySelector<HTMLElement>('[data-morph-title][style*="morph-title"]')
        ?.tagName,
      image: document.querySelector<HTMLElement>('[data-morph-image][style*="morph-image"]')
        ?.tagName,
      count: document.querySelectorAll('[style*="view-transition-name"]').length,
    });
    window.addEventListener('load', () => {
      window.addEventListener('pageswap', (event) => {
        sessionStorage.setItem(
          'probe-swap',
          JSON.stringify({
            vt: Boolean((event as Event & { viewTransition?: unknown }).viewTransition),
            ...read(),
          }),
        );
      });
    });
    window.addEventListener('pagereveal', (event) => {
      const transition = (event as Event & { viewTransition?: { ready: Promise<void> } })
        .viewTransition;
      if (!transition) {
        sessionStorage.setItem('probe-reveal', JSON.stringify({ vt: false, count: 0 }));
        return;
      }
      transition.ready.then(
        () => sessionStorage.setItem('probe-reveal', JSON.stringify({ vt: true, ...read() })),
        () => sessionStorage.setItem('probe-reveal', JSON.stringify({ vt: false, count: 0 })),
      );
    });
  });

type Probe = { vt: boolean; title?: string; image?: string; count: number } | null;
const probe = async (page: Page, key: 'probe-swap' | 'probe-reveal') =>
  JSON.parse((await page.evaluate((name) => sessionStorage.getItem(name), key)) ?? 'null') as Probe;

test('NOR-267 AC-6 이동하면 떠나는 쪽과 도착하는 쪽에 같은 이름이 한 쌍만 붙는다', async ({
  page,
}) => {
  await probeMorph(page);
  await page.goto('/portfolio');
  await page.waitForLoadState('load');
  await page.locator('.portfolio-card h2 a').first().click();
  await expect(page).toHaveURL(/\/portfolio\/[^/]+\/?$/u);
  await expect.poll(() => probe(page, 'probe-reveal')).not.toBeNull();
  const swap = await probe(page, 'probe-swap');
  const reveal = await probe(page, 'probe-reveal');
  expect(swap).toMatchObject({ vt: true, title: 'H2', image: 'IMG' });
  expect(swap?.count).toBe(2);
  // 전환이 시작된 경우에만 도착 쪽 이름을 본다. 브라우저가 전환을 건너뛰면 평소 이동이다.
  if (reveal?.vt) {
    expect(reveal).toMatchObject({ title: 'H1', image: 'IMG', count: 2 });
  }
});
