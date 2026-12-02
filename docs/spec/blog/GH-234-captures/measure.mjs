// 사용: node measure.mjs <base URL> <페이지 이름→경로 JSON> > out.json  예: node measure.mjs http://127.0.0.1:4321 '{"home":"/"}'. 페이지 종류별 등장 대상 수와 한 화면 동시 최대 수
import { chromium } from '@playwright/test';
const base = process.argv[2];
const pages = JSON.parse(process.argv[3]);
const browser = await chromium.launch();
const out = {};
for (const vp of [
  { n: 'd1366', w: 1366, h: 768 },
  { n: 'm390', w: 390, h: 780 },
]) {
  for (const [name, path] of Object.entries(pages)) {
    const ctx = await browser.newContext({ viewport: { width: vp.w, height: vp.h } });
    const page = await ctx.newPage();
    await page.goto(base + path, { waitUntil: 'load' });
    await page.waitForTimeout(500);
    const r = await page.evaluate((h) => {
      const els = [...document.querySelectorAll('[data-reveal="pending"]')];
      const tops = els.map((e) => e.getBoundingClientRect().top + scrollY).sort((a, b) => a - b);
      let max = 0;
      for (const t of tops) max = Math.max(max, tops.filter((x) => x >= t && x < t + h).length);
      const kinds = {};
      for (const e of els) kinds[e.dataset.revealKind] = (kinds[e.dataset.revealKind] || 0) + 1;
      return { total: els.length, perScreen: max, kinds };
    }, vp.h);
    out[`${vp.n} ${name}`] = r;
    await ctx.close();
  }
}
await browser.close();
console.log(JSON.stringify(out, null, 1));
