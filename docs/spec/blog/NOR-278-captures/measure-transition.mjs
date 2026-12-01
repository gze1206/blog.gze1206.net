// 페이지 전환·모핑 측정기(NOR-278). 사용: node measure-transition.mjs <기준 URL> [출력 JSON]
// 도착 문서의 pagereveal 에서 매 프레임 ::view-transition 의사 요소의 불투명도·크기를 기록하고,
// 두 면이 만드는 덮임(1-(1-new)(1-old))과 모핑 위치·크기의 마지막 변화량을 요약한다.
import { chromium } from '@playwright/test';
import { writeFileSync } from 'node:fs';

const base = process.argv[2] ?? 'https://gze1206.net';
const out = process.argv[3];
const CASES = [
  { name: '홈→소개(루트)', from: '/', click: 'a[href="/about"]' },
  { name: '포트폴리오 목록→상세(모핑)', from: '/portfolio', click: '.portfolio-card h2 a' },
  { name: '글 목록→상세(모핑)', from: '/blog', click: 'article[data-morph-href] a' },
];

const initScript = () => {
  window.__vt = [];
  addEventListener('pagereveal', (event) => {
    const vt = event.viewTransition;
    if (!vt) return;
    const t0 = performance.now();
    let done = false;
    vt.finished.finally(() => (done = true));
    const read = (sel) => getComputedStyle(document.documentElement, sel);
    const tick = () => {
      const row = { t: Math.round(performance.now() - t0) };
      try {
        row.oldOp = parseFloat(read('::view-transition-old(root)').opacity);
        row.newOp = parseFloat(read('::view-transition-new(root)').opacity);
        const g = read('::view-transition-group(morph-image)');
        row.mw = parseFloat(g.width);
        row.mh = parseFloat(g.height);
      } catch {}
      window.__vt.push(row);
      if (!done) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
};

// 같은 브라우저에서 두 번째 이동부터 전환이 건너뛰어지는 환경(로컬 HTTP)이 있어 시도마다 새 브라우저를 연다.
const attempt = async (c) => {
  const browser = await chromium.launch({ channel: 'chromium' });
  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    await context.addInitScript(initScript);
    const page = await context.newPage();
    await page.goto(base + c.from, { waitUntil: 'load' });
    await page.waitForTimeout(1200);
    await page.locator(c.click).first().click();
    await page.waitForLoadState('load');
    await page.waitForTimeout(1500);
    return await page.evaluate(() => window.__vt);
  } finally {
    await browser.close();
  }
};

const results = [];
for (const c of CASES) {
  let rows = [];
  for (let i = 0; i < 6 && rows.length === 0; i++) rows = await attempt(c);
  const cover = rows.map((r) => 1 - (1 - r.newOp) * (1 - r.oldOp));
  const steps = rows.filter((r) => r.mw).map((r, i, a) => (i ? Math.abs(r.mw - a[i - 1].mw) : 0));
  results.push({
    case: c.name,
    frames: rows.length,
    durationMs: rows.at(-1)?.t,
    minCoverage: cover.length ? +Math.min(...cover).toFixed(3) : null,
    morphLastStepPx: steps.length ? +steps.at(-2).toFixed(2) : null,
    morphMaxStepPx: steps.length ? +Math.max(...steps).toFixed(1) : null,
    series: rows,
  });
}
console.table(results.map(({ series, ...rest }) => rest));
if (out) writeFileSync(out, JSON.stringify(results, null, 2));
