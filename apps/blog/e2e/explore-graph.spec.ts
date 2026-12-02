import { expect, test, type Page } from '@playwright/test';

/**
 * 탐색 그래프 시인성·상호작용·성능 (NOR-269). 스모크 빌드의 `/smoke/graph` 는 합성 말뭉치(120편)를
 * 실제 파이프라인으로 그린다. 운영 글은 몇 편뿐이라 규모 있는 배치는 여기서만 잴 수 있다.
 */

interface Visibility {
  nodes: number;
  labels: number;
  nodeOverlapRatio: number;
  labelCollisions: number;
}

/** 글 관계 그래프(두 번째 보기)를 연다. 기본 보기는 분류 지도다(NOR-274). */
async function openGraph(page: Page, path = '/smoke/graph', tab = '글 관계'): Promise<void> {
  await page.goto(path);
  await page.getByRole('button', { name: tab }).click();
  await page.locator('.explore-graph[data-view="posts"] .post-graph[data-ready="true"]').waitFor();
}

/** 분류 지도(기본 보기)를 연다. */
async function openMap(page: Page, path = '/smoke/graph'): Promise<void> {
  await page.goto(path);
  await page.locator('.explore-graph[data-view="map"] .post-graph[data-ready="true"]').waitFor();
}

/** 화면 좌표 기준 시인성 지표. 원은 실제 원 기하로, 라벨은 상자로 겹침을 센다. */
async function measureVisibility(page: Page): Promise<Visibility> {
  return page.evaluate(() => {
    const circles = [...document.querySelectorAll<SVGCircleElement>('.post-graph__dot-node')].map(
      (node) => {
        const rect = node.getBoundingClientRect();
        return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2, r: rect.width / 2 };
      },
    );
    const labels = [...document.querySelectorAll<SVGTextElement>('.post-graph__labels text')]
      .map((node) => node.getBoundingClientRect())
      .filter((rect) => rect.width > 0);
    let overlapping = 0;
    for (let i = 0; i < circles.length; i += 1) {
      for (let j = i + 1; j < circles.length; j += 1) {
        const a = circles[i];
        const b = circles[j];
        if (a === undefined || b === undefined) continue;
        if (Math.hypot(a.x - b.x, a.y - b.y) < a.r + b.r - 0.5) overlapping += 1;
      }
    }
    let collisions = 0;
    const hits = (a: DOMRect, b: { left: number; right: number; top: number; bottom: number }) =>
      a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
    for (let i = 0; i < labels.length; i += 1) {
      const label = labels[i];
      if (label === undefined) continue;
      for (let j = i + 1; j < labels.length; j += 1) {
        const other = labels[j];
        if (other !== undefined && hits(label, other)) collisions += 1;
      }
      for (const c of circles) {
        const box = { left: c.x - c.r, right: c.x + c.r, top: c.y - c.r, bottom: c.y + c.r };
        // 글자 상자는 여백을 포함하므로 원이 상자 안쪽 모서리에 닿는 정도(2px)는 겹침으로 세지 않는다.
        const shrunk = {
          left: label.left + 2,
          right: label.right - 2,
          top: label.top + 2,
          bottom: label.bottom - 2,
        };
        if (
          hits(
            new DOMRect(
              shrunk.left,
              shrunk.top,
              shrunk.right - shrunk.left,
              shrunk.bottom - shrunk.top,
            ),
            box,
          )
        )
          collisions += 1;
      }
    }
    const pairs = (circles.length * (circles.length - 1)) / 2;
    return {
      nodes: circles.length,
      labels: labels.length,
      nodeOverlapRatio: pairs === 0 ? 0 : overlapping / pairs,
      labelCollisions: collisions,
    };
  });
}

test.describe('데스크톱 1366px', () => {
  test.use({ viewport: { width: 1366, height: 900 } });

  test('NOR-269 AC-17: 군집 범례·노드·대체 목록이 나오고 라벨 충돌 0, 노드 겹침 비율이 기준 이하다', async ({
    page,
  }) => {
    await openGraph(page);
    await expect(page.locator('.post-graph__chip')).toHaveCount(7);
    await expect(page.locator('.post-graph__node')).toHaveCount(120);
    await expect(page.locator('.post-graph__list a')).toHaveCount(120);

    const visibility = await measureVisibility(page);
    console.log(`[NOR-269 visibility 1366] ${JSON.stringify(visibility)}`);
    expect(visibility.labels).toBeGreaterThan(8);
    expect(visibility.labelCollisions).toBe(0);
    expect(visibility.nodeOverlapRatio).toBeLessThan(0.002);
  });

  test('NOR-269 AC-18: 노드에 호버하면 이웃은 또렷하고 나머지는 흐려진다', async ({ page }) => {
    await openGraph(page);
    const hub = page.locator('.post-graph__node').nth(0);
    await hub.hover({ force: true });
    await expect(page.locator('.post-graph__node.is-dim').first()).toBeAttached();
    const dimmed = await page.locator('.post-graph__node.is-dim').count();
    expect(dimmed).toBeGreaterThan(60);
    await expect(hub).not.toHaveClass(/is-dim/u);
    await expect(page.locator('.post-graph__edge.is-active').first()).toBeAttached();
  });

  test('NOR-269 AC-19: 군집 필터를 적용하면 나머지가 흐려지고 해제하면 돌아온다', async ({
    page,
  }) => {
    await openGraph(page);
    const chip = page.locator('.post-graph__chip').first();
    const size = Number((await chip.locator('.post-graph__chip-count').textContent()) ?? '0');
    await chip.click();
    await expect(page.locator('.post-graph__node.is-filtered')).toHaveCount(120 - size);
    await page.getByRole('button', { name: '필터 해제' }).click();
    await expect(page.locator('.post-graph__node.is-filtered')).toHaveCount(0);

    await page.locator('.post-graph__selects select').first().selectOption({ index: 1 });
    expect(await page.locator('.post-graph__node.is-filtered').count()).toBeGreaterThan(0);
  });

  test('NOR-269 AC-20: 화살표로 이웃 노드로 옮기고 Enter 로 미리보기를 열며 대체 목록이 같은 글을 담는다', async ({
    page,
  }) => {
    await openGraph(page);
    const stop = page.locator('.post-graph__node[tabindex="0"]');
    await stop.focus();
    const startId = await stop.getAttribute('data-id');
    let moved = false;
    for (const key of ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp']) {
      await page.keyboard.press(key);
      const id = await page.evaluate(() => document.activeElement?.getAttribute('data-id') ?? null);
      if (id !== null && id !== startId) {
        moved = true;
        break;
      }
    }
    expect(moved).toBe(true);

    const activeId = await page.evaluate(
      () => document.activeElement?.getAttribute('data-id') ?? '',
    );
    await page.keyboard.press('Enter');
    await expect(page.locator('.post-graph__selected')).toBeVisible();
    await expect(page.locator('.post-graph__action a')).toHaveAttribute(
      'href',
      new RegExp(`${activeId}$`, 'u'),
    );
    await expect(page.locator(`.post-graph__list a[href$="/${activeId}"]`)).toHaveCount(1);
  });

  test('NOR-269 AC-20: 지도를 끈 뒤에도 키보드 Enter 로 미리보기가 열린다', async ({ page }) => {
    await openGraph(page);
    await page.getByRole('button', { name: '확대' }).click();
    await page.getByRole('button', { name: '확대' }).click();
    const svg = page.locator('.post-graph__canvas svg');
    const box = await svg.boundingBox();
    if (box === null) throw new Error('svg 영역을 찾을 수 없다');
    await page.mouse.move(box.x + 300, box.y + 300);
    await page.mouse.down();
    for (let step = 1; step <= 12; step += 1)
      await page.mouse.move(box.x + 300 + step * 5, box.y + 300);
    await page.mouse.up();
    await page.locator('.post-graph__node[tabindex="0"]').focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('.post-graph__selected')).toBeVisible();
  });

  test('NOR-269 AC-21: 버튼과 ctrl+휠로 확대하고 초기화한다', async ({ page }) => {
    await openGraph(page);
    const svg = page.locator('.post-graph__canvas svg');
    await expect(svg).toHaveAttribute('data-zoom', '1.00');
    await page.getByRole('button', { name: '확대' }).click();
    expect(Number(await svg.getAttribute('data-zoom'))).toBeGreaterThan(1.5);
    await page.getByRole('button', { name: '전체 보기' }).first().click();
    await expect(svg).toHaveAttribute('data-zoom', '1.00');

    const box = await svg.boundingBox();
    if (box === null) throw new Error('svg 영역을 찾을 수 없다');
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.keyboard.down('Control');
    await page.mouse.wheel(0, -400);
    await page.keyboard.up('Control');
    await expect.poll(async () => Number(await svg.getAttribute('data-zoom'))).toBeGreaterThan(1.5);
  });

  test('NOR-269 AC-22: 동작 줄이기에서는 전환이 없고 첫 그리기와 이동 프레임이 기준 안이다', async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openGraph(page);
    const transition = await page
      .locator('.post-graph__dot-node')
      .first()
      .evaluate((node) => getComputedStyle(node).transitionDuration);
    expect(transition.split(',').every((value) => parseFloat(value) === 0)).toBe(true);

    const firstDraw = await page.evaluate(
      () => performance.getEntriesByName('post-graph:ready')[0]?.startTime ?? -1,
    );
    console.log(`[NOR-269 perf] first draw ${Math.round(firstDraw)}ms`);
    expect(firstDraw).toBeGreaterThan(0);
    expect(firstDraw).toBeLessThan(3000);

    // 확대한 뒤 끌어서 이동하는 동안 프레임 간격을 잰다.
    await page.getByRole('button', { name: '확대' }).click();
    await page.getByRole('button', { name: '확대' }).click();
    const svg = page.locator('.post-graph__canvas svg');
    const box = await svg.boundingBox();
    if (box === null) throw new Error('svg 영역을 찾을 수 없다');
    await page.evaluate(() => {
      const frames: number[] = [];
      let last = performance.now();
      const loop = () => {
        const now = performance.now();
        frames.push(now - last);
        last = now;
        (window as unknown as { __frames: number[] }).__frames = frames;
        (window as unknown as { __raf: number }).__raf = requestAnimationFrame(loop);
      };
      loop();
    });
    await page.mouse.move(box.x + 200, box.y + 200);
    await page.mouse.down();
    for (let step = 0; step < 40; step += 1)
      await page.mouse.move(box.x + 200 + step * 6, box.y + 200 + step * 3);
    await page.mouse.up();
    const frames = await page.evaluate(() => {
      cancelAnimationFrame((window as unknown as { __raf: number }).__raf);
      return (window as unknown as { __frames: number[] }).__frames.slice(2);
    });
    const sorted = [...frames].sort((a, b) => a - b);
    const p95 = sorted[Math.floor(sorted.length * 0.95)] ?? 0;
    console.log(`[NOR-269 perf] pan frames n=${frames.length} p95=${p95.toFixed(1)}ms`);
    expect(p95).toBeLessThan(60);
  });
});

test.describe('모바일 390px', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('NOR-269 AC-21: 가로 스크롤 없이 군집 요약이 기본이고 군집을 누르면 확대된 그래프로 들어간다', async ({
    page,
  }) => {
    await openGraph(page);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
    await expect(page.locator('.post-graph')).toHaveAttribute('data-view', 'summary');
    // 확대 전에는 세로 스크롤을 페이지에 남긴다.
    await expect(page.locator('.post-graph__canvas svg')).toHaveCSS('touch-action', 'pan-y');
    await expect(page.locator('.post-graph__bubble').first()).toBeVisible();

    await page.locator('.post-graph__bubble').first().click();
    await expect(page.locator('.post-graph')).toHaveAttribute('data-view', 'graph');
    expect(
      Number(await page.locator('.post-graph__canvas svg').getAttribute('data-zoom')),
    ).toBeGreaterThan(1);
    expect(await page.locator('.post-graph__node:not(.is-filtered)').count()).toBeLessThan(40);

    const visibility = await measureVisibility(page);
    console.log(`[NOR-269 visibility 390 zoomed] ${JSON.stringify(visibility)}`);
    expect(visibility.labelCollisions).toBe(0);
  });
});

test('NOR-269 AC-23: 영어 스모크 글 관계 그래프는 영어 문구로 같은 파이프라인을 그린다', async ({
  page,
}) => {
  await openGraph(page, '/smoke/graph-en', 'Post graph');
  await expect(page.getByRole('heading', { name: 'Post relationship graph' })).toBeVisible();
  await expect(page.locator('.post-graph__node')).toHaveCount(120);
  await expect(page.locator('.post-graph__list a').first()).toHaveAttribute(
    'href',
    /^\/en\/blog\//u,
  );
});

/** 툴팁 상자가 그 노드의 원·라벨 상자를 가리지 않고 캔버스 안에 있는지 잰다. */
async function tooltipClearance(page: Page): Promise<{
  inside: boolean;
  coversNode: boolean;
  coversLabel: boolean;
}> {
  return page.evaluate(() => {
    const tip = document.querySelector('.graph-tooltip')?.getBoundingClientRect();
    const canvas = document.querySelector('.post-graph__canvas svg')?.getBoundingClientRect();
    const active = document
      .querySelector('.post-graph__labels .is-focus text')
      ?.getBoundingClientRect();
    const node = document
      .querySelector(
        '.post-graph__node:hover .post-graph__dot-node, .post-graph__node:focus .post-graph__dot-node',
      )
      ?.getBoundingClientRect();
    if (tip === undefined || canvas === undefined) throw new Error('툴팁 또는 캔버스가 없다');
    const hit = (a: DOMRect, b: DOMRect | undefined): boolean =>
      b !== undefined &&
      a.left < b.right &&
      b.left < a.right &&
      a.top < b.bottom &&
      b.top < a.bottom;
    return {
      inside:
        tip.left >= canvas.left - 1 &&
        tip.right <= canvas.right + 1 &&
        tip.top >= canvas.top - 1 &&
        tip.bottom <= canvas.bottom + 1,
      coversNode: hit(tip, node),
      coversLabel: hit(tip, active),
    };
  });
}

test.describe('NOR-274 분류 지도 기본 보기', () => {
  test.use({ viewport: { width: 1366, height: 900 } });

  test('NOR-274 AC-10: 기본 보기는 분류 지도이고 SVG 에 title 이 없으며 aria-label 이 있다', async ({
    page,
  }) => {
    await openMap(page);
    await expect(page.getByRole('heading', { name: '카테고리·태그 지도' })).toBeVisible();
    await expect(page.getByRole('button', { name: '분류 지도' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    for (const view of ['map', 'posts'] as const) {
      if (view === 'posts') await openGraph(page);
      const svg = page.locator('.post-graph__canvas svg');
      await expect(svg.locator('title')).toHaveCount(0);
      await expect(svg.locator('[title]')).toHaveCount(0);
      expect(await svg.getAttribute('aria-label')).toBeTruthy();
      const describedBy = await svg.getAttribute('aria-describedby');
      await expect(page.locator(`#${describedBy}`)).not.toBeEmpty();
    }
  });

  test('NOR-274 AC-6: 분류 지도는 라벨 충돌이 없고 카테고리·태그 노드가 함께 나온다', async ({
    page,
  }) => {
    await openMap(page);
    const categories = await page.locator('.taxonomy-map__node.is-category').count();
    const tags = await page.locator('.taxonomy-map__node.is-tag').count();
    expect(categories).toBeGreaterThan(3);
    expect(tags).toBeGreaterThan(10);
    const visibility = await measureVisibility(page);
    console.log(`[NOR-274 map visibility 1366] ${JSON.stringify(visibility)}`);
    expect(visibility.labelCollisions).toBe(0);
    expect(visibility.nodeOverlapRatio).toBeLessThan(0.002);
  });

  test('NOR-274 AC-12: 노드 호버·포커스 시 자체 툴팁이 노드와 라벨을 가리지 않고 뜬다', async ({
    page,
  }) => {
    await openMap(page);
    const first = page.locator('.taxonomy-map__node').nth(2);
    await first.hover({ force: true });
    const tip = page.locator('.graph-tooltip');
    await expect(tip).toBeVisible();
    await expect(tip).not.toContainText('글 사이의 관계 그래프');
    expect(await tooltipClearance(page)).toEqual({
      inside: true,
      coversNode: false,
      coversLabel: false,
    });

    // 키보드 포커스에서도 같은 툴팁이 뜬다.
    await page.mouse.move(0, 0);
    await expect(tip).toHaveCount(0);
    await page.locator('.taxonomy-map__node[tabindex="0"]').focus();
    await expect(tip).toBeVisible();

    // 글 관계 그래프의 툴팁은 글 제목·날짜·태그를 보여 준다.
    await openGraph(page);
    await page.locator('.post-graph__node').nth(5).hover({ force: true });
    await expect(page.locator('.graph-tooltip__title')).toBeVisible();
    await expect(page.locator('.graph-tooltip__meta')).toContainText(/\d{4}-\d{2}-\d{2}/u);
    const clearance = await tooltipClearance(page);
    expect(clearance.inside).toBe(true);
    expect(clearance.coversNode).toBe(false);
    expect(clearance.coversLabel).toBe(false);
  });

  test('NOR-274 AC-11: 노드를 고르면 글 목록이 나오고 "글 관계로 보기" 로 그 분류의 글 그래프로 이어진다', async ({
    page,
  }) => {
    await openMap(page);
    const tag = page.locator('.taxonomy-map__node.is-tag').first();
    const name = (await tag.getAttribute('aria-label')) ?? '';
    await tag.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('.post-graph__selected')).toBeVisible();
    expect(await page.locator('.post-graph__related a').count()).toBeGreaterThan(0);
    await expect(page.getByRole('link', { name: /태그 페이지/u })).toHaveAttribute(
      'href',
      /^\/tags\//u,
    );

    await page.getByRole('button', { name: '글 관계로 보기' }).click();
    await expect(page.locator('.explore-graph')).toHaveAttribute('data-view', 'posts');
    await expect(page.locator('.post-graph__count')).toContainText('조건에 맞는 글');
    expect(name).not.toBe('');
    expect(await page.locator('.post-graph__node.is-filtered').count()).toBeGreaterThan(0);
  });

  test('GH-213 AC-6: 노드에 호버해 이웃이 아닌 노드가 흐려져도 라벨은 줄지 않는다', async ({
    page,
  }) => {
    await openMap(page);
    const labels = page.locator('.post-graph__labels text');
    const idle = await labels.count();
    expect(idle).toBeGreaterThan(0);
    await page.locator('.taxonomy-map__node.is-tag').first().hover();
    await expect(page.locator('.post-graph__labels .is-dim').first()).toBeAttached();
    expect(await labels.count()).toBeGreaterThanOrEqual(idle);
  });

  test('NOR-274 AC-13: 분류 지도의 대체 목록이 모든 카테고리를 담는다', async ({ page }) => {
    await openMap(page);
    const categories = await page.locator('.taxonomy-map__node.is-category').count();
    await page.locator('.post-graph__list summary').click();
    await expect(page.locator('.post-graph__list section')).toHaveCount(categories);
  });
});

test.describe('NOR-274 모바일·영어', () => {
  test('NOR-274 AC-13: 390px 에서 가로 스크롤이 없고 분류 지도가 기본이다', async ({ browser }) => {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
      colorScheme: 'dark',
    });
    const page = await context.newPage();
    await openMap(page);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
    ).toBeLessThanOrEqual(0);
    await expect(page.locator('.taxonomy-map')).toBeVisible();
    await context.close();
  });

  test('NOR-274 AC-13: 영어 스모크도 분류 지도가 기본이고 영어 문구를 쓴다', async ({ page }) => {
    await openMap(page, '/smoke/graph-en');
    await expect(page.getByRole('heading', { name: 'Category and tag map' })).toBeVisible();
    await page.locator('.taxonomy-map__node').first().focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('button', { name: 'See as post graph' })).toBeVisible();
    // 영어에는 분류 페이지가 없으므로 이동 링크를 두지 않는다.
    await expect(page.locator('.post-graph__action a')).toHaveCount(0);
  });
});
