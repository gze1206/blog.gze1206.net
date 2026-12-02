// 스크롤 등장 전후 비교(GH-230). 사용: node capture.mjs <전 URL> <후 URL> <출력 디렉터리>
// 같은 스크롤(초당 약 700px)로 첫 화면 아래 카드를 화면 중간까지 올리며 불투명도·이동량을 100ms 간격으로 재고,
// 프레임 4장을 접촉 시트(위 전, 아래 후)로 남긴다. 조합: 모바일 390 / 데스크톱 1366 × 다크·라이트 × 한·영.
import { chromium } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';

const [before, after, out] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
const combos = [
  { name: 'm390-dark-ko', width: 390, height: 780, scheme: 'dark', path: '/portfolio' },
  { name: 'm390-light-en', width: 390, height: 780, scheme: 'light', path: '/en/portfolio' },
  { name: 'd1366-dark-en', width: 1366, height: 768, scheme: 'dark', path: '/en/about' },
  { name: 'd1366-light-ko', width: 1366, height: 768, scheme: 'light', path: '/portfolio' },
];
const SELECTORS =
  '.home-section, .portfolio-list > li, .related-list > li, .career-timeline > li, .detail__section, article.border-b';

const run = async (base, combo) => {
  const context = await browser.newContext({
    viewport: { width: combo.width, height: combo.height },
    colorScheme: combo.scheme,
  });
  const page = await context.newPage();
  await page.goto(base + combo.path, { waitUntil: 'load' });
  await page.waitForTimeout(800);
  const target = await page.evaluateHandle(
    ([selectors, height]) =>
      [...document.querySelectorAll(selectors)].find(
        (el) => el.getBoundingClientRect().top > height + 40,
      ),
    [`[data-reveal="pending"], ${SELECTORS}`, combo.height],
  );
  const top = await target.evaluate((el) => el.getBoundingClientRect().top + scrollY);
  const goal = top - combo.height * 0.45;
  const series = [];
  const frames = [];
  const sample = async (t) => {
    const state = await target.evaluate((el) => {
      const style = getComputedStyle(el);
      return {
        opacity: Number(Number(style.opacity).toFixed(2)),
        offset: Math.round(
          new DOMMatrixReadOnly(style.transform).f + new DOMMatrixReadOnly(style.transform).e,
        ),
      };
    });
    series.push({ t, ...state });
  };
  // 도착 직전 위치까지는 순간 이동하고, 마지막 구간(화면 아래 가장자리에서 중간까지)만 초당 약 700px 로 내린다.
  const lead = combo.height * 0.7;
  await page.evaluate((y) => window.scrollTo({ top: y, behavior: 'instant' }), goal - lead);
  await page.waitForTimeout(150);
  const started = Date.now();
  const frameAt = new Set([0, 200, 450, 900]);
  let scrolled = 0;
  while (Date.now() - started <= 1200) {
    const t = Date.now() - started;
    if (scrolled < lead) {
      scrolled = Math.min(lead, (t / 1000) * 700);
      await page.evaluate(
        (y) => window.scrollTo({ top: y, behavior: 'instant' }),
        goal - lead + scrolled,
      );
    }
    if (Math.round(t / 100) * 100 === t || t % 100 < 25) await sample(Math.round(t / 100) * 100);
    for (const mark of [...frameAt]) {
      if (t >= mark) {
        frames.push({ mark, png: await page.screenshot({ type: 'jpeg', quality: 60 }) });
        frameAt.delete(mark);
      }
    }
    await page.waitForTimeout(16);
  }
  await context.close();
  const dedup = [...new Map(series.map((row) => [row.t, row])).values()];
  return { series: dedup, frames };
};

const results = {};
for (const combo of combos) {
  const [b, a] = [await run(before, combo), await run(after, combo)];
  results[combo.name] = { before: b.series, after: a.series };
  const sheet = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
  const scale = combo.width > 500 ? 0.26 : 0.36;
  const row = (label, frames) =>
    `<h3>${label}</h3><div style="display:flex;gap:8px">${frames
      .map(
        (f) =>
          `<figure style="margin:0"><img style="width:${combo.width * scale}px;border:1px solid #888" src="data:image/jpeg;base64,${f.png.toString('base64')}"><figcaption>+${f.mark}ms</figcaption></figure>`,
      )
      .join('')}</div>`;
  await sheet.setContent(
    `<body style="font:14px sans-serif;margin:12px;background:#fff">${combo.name}${row('전', b.frames)}${row('후', a.frames)}</body>`,
  );
  await sheet.screenshot({ path: `${out}/${combo.name}.png`, fullPage: true });
  await sheet.close();
}
writeFileSync(`${out}/series.json`, JSON.stringify(results, null, 1));
await browser.close();
