import { expect, test, type Page } from '@playwright/test';

const SCRIPT = 'https://comments.gze1206.net/comentario.js';

/** 외부 댓글 서버에 실제로 요청하지 않는다. 스크립트 요청 횟수만 센다. */
async function stubCommentsServer(page: Page): Promise<{ requests: () => number }> {
  let count = 0;
  await page.route('https://comments.gze1206.net/**', async (route) => {
    if (route.request().url() === SCRIPT) count += 1;
    await route.fulfill({ status: 200, contentType: 'text/javascript', body: '' });
  });
  return { requests: () => count };
}

async function openFirstPost(page: Page): Promise<string> {
  await page.goto('/blog');
  const href = await page.locator('main article a[href^="/blog/"]').first().getAttribute('href');
  expect(href).toBeTruthy();
  await page.goto(href ?? '/');
  return new URL(page.url()).pathname;
}

test('NOR-200 AC-3: 글 상세는 댓글 영역을 두고 가까워질 때 스크립트를 한 번 붙인다', async ({
  page,
}) => {
  const server = await stubCommentsServer(page);
  // 본문이 긴 글이어야 첫 화면에서 댓글 영역이 멀다.
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/blog/c-9-0-record-type');
  const path = new URL(page.url()).pathname;
  const section = page.locator('section#comments');
  await expect(section.getByRole('heading', { name: '댓글' })).toHaveCount(1);
  const tag = section.locator('comentario-comments');
  await expect(tag).toHaveAttribute('page-id', path);
  await expect(tag).toHaveAttribute('lang', 'ko');
  await expect(tag).toHaveAttribute('theme', /^(light|dark)$/u);
  await expect(page.locator(`script[src="${SCRIPT}"]`)).toHaveCount(0);

  await section.scrollIntoViewIfNeeded();
  const script = page.locator(`script[src="${SCRIPT}"]`);
  await expect(script).toHaveCount(1);
  await expect(script).toHaveAttribute('integrity', /^sha384-/u);
  await expect(script).toHaveAttribute('crossorigin', 'anonymous');
  await page.mouse.wheel(0, -2000);
  await section.scrollIntoViewIfNeeded();
  await expect(page.locator(`script[src="${SCRIPT}"]`)).toHaveCount(1);
  expect(server.requests()).toBe(1);
});

test('NOR-200 AC-4: 사이트 테마를 바꾸면 댓글 theme 이 따라 바뀐다', async ({ page }) => {
  await stubCommentsServer(page);
  await openFirstPost(page);
  const tag = page.locator('section#comments comentario-comments');
  await expect(tag).toHaveAttribute('theme', /^(light|dark)$/u);
  const before = await tag.getAttribute('theme');
  await page.getByRole('button', { name: /모드로 전환/u }).click();
  await expect(tag).toHaveAttribute('theme', before === 'dark' ? 'light' : 'dark');
});

test('NOR-200 AC-5: 글 상세가 아닌 페이지에는 댓글 영역이 없다', async ({ page }) => {
  await stubCommentsServer(page);
  for (const path of ['/', '/blog', '/about']) {
    await page.goto(path);
    await expect(page.locator('comentario-comments')).toHaveCount(0);
    await expect(page.locator('section#comments')).toHaveCount(0);
  }
});

/**
 * 실제 위젯의 단계(NOR-276 spec 의 계측)를 흉내 낸 가짜 스크립트: 로딩 0px → 푸터만 52px →
 * 스켈레톤 648px → 실제 내용 253px.
 */
const FAKE_WIDGET = `
class FakeComments extends HTMLElement {
  connectedCallback() {
    const root = document.createElement('div');
    root.className = 'comentario-root';
    this.append(root);
    setTimeout(() => {
      root.innerHTML = '<div class="comentario-footer" style="height:52px">Powered by Comentario</div>';
    }, 200);
    setTimeout(() => {
      root.innerHTML = '<div class="comentario-main-area"><div class="comentario-main-area-placeholder" style="height:648px">…</div></div>';
    }, 700);
    setTimeout(() => {
      root.innerHTML = '<div class="comentario-main-area"><div style="height:200px">댓글을 입력하세요</div><ul class="comentario-comments"></ul></div><div class="comentario-footer" style="height:53px">Powered by Comentario</div>';
    }, 900);
  }
}
customElements.define('comentario-comments', FakeComments);
`;

interface Frame {
  t: number;
  visible: boolean;
  skeleton: boolean;
  ready: boolean;
  theme: string | null;
  footerTop: number;
}

/** 가짜 위젯을 쓰고, 프레임마다 보임·스켈레톤·테마·아래 내용의 위치를 기록한다. */
async function recordFrames(
  page: Page,
  options: { scheme: 'dark' | 'light'; failScript?: boolean },
): Promise<void> {
  await page.emulateMedia({ colorScheme: options.scheme });
  await page.route('https://comments.gze1206.net/**', async (route) => {
    if (options.failScript) return route.abort();
    await route.fulfill({
      status: 200,
      contentType: 'text/javascript',
      headers: { 'access-control-allow-origin': '*' },
      body: FAKE_WIDGET,
    });
  });
  await page.addInitScript(() => {
    // 가짜 스크립트는 고정 SRI 해시와 맞지 않는다. 이 검사만 건너뛴다.
    Object.defineProperty(HTMLScriptElement.prototype, 'integrity', {
      set() {},
      get: () => '',
    });
    const w = window as unknown as { __frames: unknown[]; __cls: number };
    w.__frames = [];
    w.__cls = 0;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        const shift = entry as unknown as { value: number; hadRecentInput: boolean };
        if (!shift.hadRecentInput) w.__cls += shift.value;
      }
    }).observe({ type: 'layout-shift', buffered: true });
    const t0 = performance.now();
    const tick = () => {
      const tag = document.querySelector('section#comments comentario-comments');
      if (tag) {
        const style = getComputedStyle(tag);
        const rect = tag.getBoundingClientRect();
        w.__frames.push({
          t: Math.round(performance.now() - t0),
          visible: Number(style.opacity) > 0 && style.visibility !== 'hidden' && rect.height > 0,
          skeleton: tag.querySelector('.comentario-main-area-placeholder') !== null,
          ready: tag.querySelector('ul.comentario-comments') !== null,
          theme: tag.getAttribute('theme'),
          footerTop: Math.round(
            (document.querySelector('footer')?.getBoundingClientRect().top ?? 0) + scrollY,
          ),
        });
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}

async function frames(page: Page): Promise<{ frames: Frame[]; cls: number }> {
  return page.evaluate(() => {
    const w = window as unknown as { __frames: Frame[]; __cls: number };
    return { frames: w.__frames, cls: w.__cls };
  });
}

test.describe('NOR-276 댓글 깜빡임', () => {
  test.use({ viewport: { width: 1280, height: 720 } });

  for (const scheme of ['light', 'dark'] as const) {
    test(`NOR-276 AC-3, NOR-276 AC-4, NOR-276 AC-5: ${scheme} 에서 스켈레톤이 보이지 않고 아래 내용이 움직이지 않는다`, async ({
      page,
    }) => {
      await recordFrames(page, { scheme });
      await page.goto('/blog/c-9-0-record-type');
      // 글꼴이 바뀌며 생기는 첫 로드의 이동은 이 검사의 대상이 아니다. 안정된 뒤부터 기록한다.
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      await page.evaluate(() => {
        const w = window as unknown as { __frames: unknown[]; __cls: number };
        w.__frames.length = 0;
        w.__cls = 0;
      });
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      await expect(page.locator('section#comments .comments-slot')).toHaveAttribute(
        'data-state',
        'ready',
      );
      await page.waitForTimeout(500);
      const result = await frames(page);
      const seen = result.frames.filter((f) => f.t > 0);
      expect(seen.some((f) => f.skeleton)).toBe(true);
      // 스켈레톤이 있는 프레임, 아직 준비되지 않은 프레임은 보이지 않는다.
      expect(seen.filter((f) => f.visible && !f.ready)).toEqual([]);
      expect(seen.filter((f) => f.visible && f.skeleton)).toEqual([]);
      expect(seen.some((f) => f.visible && f.ready)).toBe(true);
      // 위젯이 나타나는 동안 아래 내용(푸터)의 위치가 변하지 않는다.
      const tops = new Set(seen.map((f) => f.footerTop));
      expect([...tops]).toHaveLength(1);
      // 0 이어야 하지만 첫 로드의 부동소수점 잔여분(1e-6 수준)은 허용한다(운영 계측 전: 0.114).
      expect(result.cls).toBeLessThan(0.001);
      // 위젯이 그리기 시작한(스켈레톤·내용) 프레임은 모두 처음부터 맞는 테마다.
      expect(seen.filter((f) => (f.skeleton || f.ready) && f.theme !== scheme)).toEqual([]);
    });
  }

  test('NOR-276 AC-6: 위젯이 끝내 준비되지 않아도 스크립트 오류 때 드러낸다', async ({ page }) => {
    await recordFrames(page, { scheme: 'light', failScript: true });
    await page.goto('/blog/c-9-0-record-type');
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect(page.locator('section#comments .comments-slot')).toHaveAttribute(
      'data-state',
      'ready',
    );
  });
});
