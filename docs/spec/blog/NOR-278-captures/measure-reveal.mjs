// 스크롤 등장 측정기(NOR-278). 사용: node measure-reveal.mjs <기준 URL> [출력 JSON]
// 페이지마다 스크롤 속도별로 내리며 매 프레임 등장 대상의 위치와 불투명도를 기록해 요약한다.
import { chromium } from '@playwright/test';
import { writeFileSync } from 'node:fs';

const base = process.argv[2] ?? 'https://gze1206.net';
const out = process.argv[3];
const PAGES = ['/', '/about', '/portfolio', '/portfolio/mabinogi-mobile', '/blog', '/blog/c-9-0-record-type'];
const SPEEDS = { slow: 300, normal: 1000, fast: 3000, jump: Infinity };
const SELECTOR = [
  '.home-section',
  '.portfolio-list > li',
  '.related-list > li',
  '.career-timeline > li',
  '.detail__section',
  'article.border-b',
].join(',');

const browser = await chromium.launch();
const results = [];
for (const path of PAGES) {
  for (const [speedName, speed] of Object.entries(SPEEDS)) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();
    await page.goto(base + path, { waitUntil: 'load' });
    await page.waitForTimeout(1200);
    const r = await page.evaluate(
      ({ selector, speed }) =>
        new Promise((resolve) => {
          const els = [...document.querySelectorAll(selector)];
          const vh = window.innerHeight;
          const max = document.documentElement.scrollHeight - vh;
          const stats = els.map(() => ({ frames: 0, blank: 0, firstSeen: null, firstShown: null }));
          let last = performance.now();
          let y = 0;
          let settleFrames = 0;
          const sample = (dt) => {
            els.forEach((el, i) => {
              const rect = el.getBoundingClientRect();
              const visible = Math.min(rect.bottom, vh) - Math.max(rect.top, 0);
              const op = parseFloat(getComputedStyle(el).opacity);
              const s = stats[i];
              if (visible >= Math.min(80, rect.height * 0.3)) {
                s.frames++;
                if (s.firstSeen === null) s.firstSeen = { top: rect.top / vh, op };
                if (op < 0.6) s.blank += dt;
              }
              if (s.firstShown === null && op >= 0.6 && rect.top < vh) s.firstShown = { top: rect.top / vh };
            });
          };
          const step = (now) => {
            const dt = now - last;
            last = now;
            if (speed === Infinity) {
              window.scrollTo(0, max);
              settleFrames++;
              sample(dt);
              if (settleFrames > 90) finish();
              else requestAnimationFrame(step);
              return;
            }
            y = Math.min(max, y + (speed * dt) / 1000);
            window.scrollTo(0, y);
            sample(dt);
            if (y >= max) {
              settleFrames++;
              if (settleFrames > 60) return finish();
            }
            requestAnimationFrame(step);
          };
          const finish = () => {
            const seen = stats.filter((s) => s.firstSeen);
            const blank = seen.map((s) => s.blank);
            const shown = seen.filter((s) => s.firstShown).map((s) => s.firstShown.top);
            resolve({
              elements: els.length,
              seen: seen.length,
              blankMsMax: Math.round(Math.max(0, ...blank)),
              blankMsTotal: Math.round(blank.reduce((a, b) => a + b, 0)),
              firstSeenOpacityAvg: +(seen.reduce((a, s) => a + s.firstSeen.op, 0) / (seen.length || 1)).toFixed(2),
              shownTopAvg: shown.length ? +(shown.reduce((a, b) => a + b, 0) / shown.length).toFixed(2) : null,
            });
          };
          requestAnimationFrame((t) => {
            last = t;
            requestAnimationFrame(step);
          });
        }),
      { selector: SELECTOR, speed },
    );
    results.push({ path, speed: speedName, ...r });
    await context.close();
  }
}
await browser.close();
console.table(results);
if (out) writeFileSync(out, JSON.stringify(results, null, 2));
