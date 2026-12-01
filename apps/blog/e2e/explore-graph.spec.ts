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

async function openGraph(page: Page, path = '/smoke/graph'): Promise<void> {
  await page.goto(path);
  await page.locator('.post-graph[data-ready="true"]').waitFor();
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

test('NOR-269 AC-23: 영어 스모크 그래프는 영어 문구로 같은 파이프라인을 그린다', async ({
  page,
}) => {
  await openGraph(page, '/smoke/graph-en');
  await expect(page.getByRole('heading', { name: 'Post relationship graph' })).toBeVisible();
  await expect(page.locator('.post-graph__node')).toHaveCount(120);
  await expect(page.locator('.post-graph__list a').first()).toHaveAttribute(
    'href',
    /^\/en\/blog\//u,
  );
});
