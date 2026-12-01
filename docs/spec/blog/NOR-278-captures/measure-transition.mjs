// 페이지 전환·모핑 측정기(NOR-278). 사용: node measure-transition.mjs <기준 URL> [출력 JSON]
// 도착 문서의 pagereveal 에서 매 프레임 ::view-transition 의사 요소의 불투명도·크기를 기록하고,
// 두 면이 만드는 덮임(1-(1-new)(1-old'))과 마지막 프레임 변화량을 요약한다.
import { chromium } from '@playwright/test';
import { writeFileSync } from 'node:fs';

const base = process.argv[2] ?? 'https://gze1206.net';
const out = process.argv[3];
const CASES = [
  { name: '홈→소개(루트)', from: '/', click: 'a[href="/about"]' },
  { name: '포트폴리오 목록→상세(모핑)', from: '/portfolio', click: '.portfolio-card h2 a' },
  { name: '글 목록→상세(모핑)', from: '/blog', click: 'article[data-morph-href] h2 a, article[data-morph-href] a' },
];

const browser = await chromium.launch();
const results = [];
for (const c of CASES) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await context.addInitScript(() => {
    window.__vt = [];
    addEventListener('pagereveal', (event) => {
      const vt = event.viewTransition;
      if (!vt) return;
      const t0 = performance.now();
      let done = false;
      vt.finished.finally(() => (done = true));
      const read = (sel) => getComputedStyle(document.documentElement, sel);
      const tick = () => {
        const t = performance.now() - t0;
        const row = { t: Math.round(t) };
        try {
          row.oldOp = parseFloat(read('::view-transition-old(root)').opacity);
          row.newOp = parseFloat(read('::view-transition-new(root)').opacity);
          row.newTy = read('::view-transition-new(root)').transform;
          const g = read('::view-transition-group(morph-image)');
          row.mw = parseFloat(g.width);
          row.mh = parseFloat(g.height);
          const mo = read('::view-transition-old(morph-image)');
          const mn = read('::view-transition-new(morph-image)');
          row.mOld = parseFloat(mo.opacity);
          row.mNew = parseFloat(mn.opacity);
        } catch {}
        window.__vt.push(row);
        if (!done) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
  });
  const page = await context.newPage();
  await page.goto(base + c.from, { waitUntil: 'load' });
  await page.waitForTimeout(1500);
  await page.locator(c.click).first().click();
  await page.waitForLoadState('load');
  await page.waitForTimeout(1500);
  const rows = await page.evaluate(() => window.__vt);
  const cover = rows.map((r) => ({ t: r.t, cover: +(1 - (1 - r.newOp) * (1 - r.oldOp)).toFixed(3) }));
  const minCover = cover.length ? Math.min(...cover.map((x) => x.cover)) : null;
  const last = rows.slice(-4);
  const morphDeltas = rows.filter((r) => r.mw).map((r, i, a) => (i ? Math.abs(r.mw - a[i - 1].mw) : 0));
  results.push({
    case: c.name,
    frames: rows.length,
    durationMs: rows.at(-1)?.t,
    minCoverage: minCover,
    lastFrames: last,
    morphLastStepPx: morphDeltas.length ? +morphDeltas.at(-1).toFixed(1) : null,
    morphMaxStepPx: morphDeltas.length ? +Math.max(...morphDeltas).toFixed(1) : null,
    series: rows,
  });
  await context.close();
}
await browser.close();
for (const r of results) {
  console.log(r.case, { frames: r.frames, durationMs: r.durationMs, minCoverage: r.minCoverage, morphLastStepPx: r.morphLastStepPx, morphMaxStepPx: r.morphMaxStepPx });
  console.log(' 마지막 프레임', JSON.stringify(r.lastFrames));
}
if (out) writeFileSync(out, JSON.stringify(results, null, 2));
