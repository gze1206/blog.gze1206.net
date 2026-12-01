// 스크롤 성능 측정기(NOR-278). 사용: node measure-perf.mjs <기준 URL>
// 페이지마다 끝까지 일정 속도로 내리며 누적 레이아웃 이동(CLS)과 긴 프레임(>25ms) 수, 프레임 간격 p95 를 잰다.
import { chromium } from '@playwright/test';

const base = process.argv[2] ?? 'https://gze1206.net';
const PAGES = ['/', '/about', '/portfolio', '/blog'];
const browser = await chromium.launch();
const rows = [];
for (const path of PAGES) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await page.goto(base + path, { waitUntil: 'load' });
  await page.waitForTimeout(1000);
  const r = await page.evaluate(
    () =>
      new Promise((resolve) => {
        let cls = 0;
        new PerformanceObserver((list) => {
          for (const e of list.getEntries()) if (!e.hadRecentInput) cls += e.value;
        }).observe({ type: 'layout-shift', buffered: true });
        const max = document.documentElement.scrollHeight - innerHeight;
        const gaps = [];
        let y = 0;
        let last = performance.now();
        const step = (now) => {
          gaps.push(now - last);
          const dt = now - last;
          last = now;
          y = Math.min(max, y + (800 * dt) / 1000);
          window.scrollTo({ top: y, behavior: 'instant' });
          if (y < max) requestAnimationFrame(step);
          else
            setTimeout(() => {
              const sorted = [...gaps.slice(2)].sort((a, b) => a - b);
              resolve({
                frames: sorted.length,
                longFrames: sorted.filter((g) => g > 25).length,
                p95: +sorted[Math.floor(sorted.length * 0.95)].toFixed(1),
                cls: +cls.toFixed(4),
              });
            }, 300);
        };
        requestAnimationFrame((t) => {
          last = t;
          requestAnimationFrame(step);
        });
      }),
  );
  rows.push({ path, ...r });
  await page.close();
}
await browser.close();
console.table(rows);
