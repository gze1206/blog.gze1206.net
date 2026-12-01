// NOR-268 AC-3 NOR-268 AC-4 NOR-268 AC-5 NOR-268 AC-6 NOR-268 AC-7 NOR-272 AC-5
import { expect, test, type Page } from '@playwright/test';

const viewports = [
  { name: '데스크톱', width: 1366, height: 800 },
  { name: '모바일', width: 390, height: 844 },
] as const;
const carouselPages = ['/portfolio', '/en/portfolio', '/', '/en'];

/** 슬라이드를 하나씩 넘기며 이미지 칸의 크기와 본문 제목의 위치(슬라이드 기준)를 모은다. */
const measureSlides = async (page: Page) => {
  const hero = page.locator('[data-portfolio-hero]');
  const count = await hero.locator('[data-slide]').count();
  const rows: {
    index: number;
    placeholder: boolean;
    imageW: number;
    imageH: number;
    titleTop: number;
    slideH: number;
  }[] = [];
  for (let index = 0; index < count; index++) {
    if (index > 0) await hero.locator('[data-next]').click();
    await page.mouse.move(0, 0);
    await page.waitForTimeout(650);
    rows.push(
      await hero
        .locator('[data-slide]')
        .nth(index)
        .evaluate((slide, i) => {
          const media = slide.querySelector<HTMLElement>('.portfolio-hero__image');
          const title = slide.querySelector<HTMLElement>('h2');
          const box = slide.getBoundingClientRect();
          const image = media?.getBoundingClientRect();
          return {
            index: i,
            placeholder: Boolean(media?.hasAttribute('data-placeholder')),
            imageW: Math.round(image?.width ?? 0),
            imageH: Math.round(image?.height ?? 0),
            titleTop: Math.round((title?.getBoundingClientRect().top ?? 0) - box.top),
            slideH: Math.round(box.height),
          };
        }, index),
    );
  }
  return rows;
};

for (const viewport of viewports) {
  for (const path of carouselPages) {
    test(`NOR-268 AC-3 ${viewport.name} ${path}: 슬라이드마다 이미지 칸과 본문 위치가 같다`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await page.goto(path);
      const rows = await measureSlides(page);
      expect(rows.length).toBeGreaterThan(2);
      // 이미지 없는 항목이 실제로 하나는 있어야 이 검사가 의미가 있다.
      expect(rows.some((row) => row.placeholder)).toBe(true);
      const first = rows[0];
      if (!first) throw new Error('slides missing');
      for (const row of rows) {
        expect(row.imageH, `${path} 슬라이드 ${row.index + 1} 이미지 높이`).toBeGreaterThan(40);
        expect(row.imageH).toBe(first.imageH);
        expect(row.imageW).toBe(first.imageW);
        expect(row.titleTop).toBe(first.titleTop);
        expect(row.slideH).toBe(first.slideH);
      }
    });
  }
}

test('NOR-268 AC-4 포트폴리오 목록 카드의 이미지 칸이 항목마다 같다', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 800 });
  await page.goto('/portfolio');
  const boxes = await page.locator('.portfolio-card__image').evaluateAll((nodes) =>
    nodes.map((node) => {
      const box = node.getBoundingClientRect();
      return {
        w: Math.round(box.width),
        h: Math.round(box.height),
        ph: node.hasAttribute('data-placeholder'),
      };
    }),
  );
  expect(boxes.length).toBeGreaterThan(2);
  expect(boxes.some((box) => box.ph)).toBe(true);
  for (const box of boxes) {
    expect(box.h).toBeGreaterThan(40);
    expect(box.w).toBe(boxes[0]?.w);
    expect(box.h).toBe(boxes[0]?.h);
  }
});

test('NOR-268 AC-5 포트폴리오 상세 상단에 이미지가 없어도 같은 종횡비의 자리가 있다', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1366, height: 800 });
  await page.goto('/portfolio/gameduo-playable-ads');
  const cover = page.locator('.detail__cover');
  await expect(cover).toHaveCount(1);
  await expect(cover).toHaveAttribute('data-placeholder', '');
  const box = await cover.boundingBox();
  expect(box && box.height > 100).toBe(true);
  expect(Math.abs((box?.width ?? 0) / (box?.height ?? 1) - 16 / 9)).toBeLessThan(0.02);
});

test('NOR-268 AC-6 경력 상세의 참여 프로젝트 카드마다 이미지 칸이 있다', async ({ page }) => {
  await page.goto('/experience/gameduo');
  const cards = page.locator('.related-card');
  const count = await cards.count();
  expect(count).toBeGreaterThan(0);
  for (let i = 0; i < count; i++) {
    const thumb = cards.nth(i).locator('.related-card__thumb');
    await expect(thumb).toHaveCount(1);
    const box = await thumb.boundingBox();
    expect(box && box.height > 20 && box.width > 60).toBe(true);
    // 플레이스홀더는 그라디언트 배경을 잃지 않는다(이미지용 배경색이 덮어쓰면 단색이 된다).
    if (await thumb.evaluate((node) => node.hasAttribute('data-placeholder'))) {
      expect(await thumb.evaluate((node) => getComputedStyle(node).backgroundImage)).toContain(
        'gradient',
      );
    }
  }
});

for (const path of ['/portfolio', '/portfolio/gameduo-playable-ads', '/experience/gameduo', '/']) {
  test(`NOR-268 AC-7 플레이스홀더는 장식이다 (${path})`, async ({ page }) => {
    await page.goto(path);
    const placeholders = page.locator('[data-placeholder]');
    expect(await placeholders.count()).toBeGreaterThan(0);
    const states = await placeholders.evaluateAll((nodes) =>
      nodes.map((node) => ({
        hidden: node.getAttribute('aria-hidden'),
        tag: node.tagName,
        label: node.getAttribute('aria-label') ?? node.getAttribute('alt'),
        inImg: node.closest('img') !== null,
      })),
    );
    for (const state of states) {
      expect(state).toEqual({ hidden: 'true', tag: 'DIV', label: null, inImg: false });
    }
  });
}

// NOR-272 AC-5: 자리표시 문구는 단어를 자르지 않고 칸을 넘치지 않는다.
for (const viewport of viewports) {
  for (const path of ['/portfolio', '/en/portfolio', '/portfolio/gameduo-playable-ads']) {
    test(`NOR-272 AC-5 ${viewport.name} ${path}: 자리표시 문구가 칸 안에 들어가고 어색하게 잘리지 않는다`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await page.goto(path);
      const marks = await page.locator('[data-placeholder]').evaluateAll((nodes) =>
        nodes.map((node) => {
          const mark = node.querySelector<HTMLElement>('.image-placeholder__mark');
          const box = node.getBoundingClientRect();
          const text = mark?.getBoundingClientRect();
          return {
            text: mark?.textContent?.trim() ?? '',
            fits:
              text !== undefined &&
              text.left >= box.left - 1 &&
              text.right <= box.right + 1 &&
              text.top >= box.top - 1 &&
              text.bottom <= box.bottom + 1,
          };
        }),
      );
      expect(marks.length).toBeGreaterThan(0);
      for (const mark of marks) {
        expect(mark.text, '문구가 비어 있다').not.toBe('');
        expect(mark.fits, `${mark.text} 가 칸을 넘친다`).toBe(true);
        // 한글 제목의 앞 두 글자만 자른 표기('게임', '마비')가 아니어야 한다.
        expect(['게임', '마비', '테라']).not.toContain(mark.text);
      }
    });
  }
}
