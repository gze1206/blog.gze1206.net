import { chromium } from '@playwright/test';
const base = process.argv[2];
const b = await chromium.launch();
const page = await (await b.newContext({ viewport: { width: 1366, height: 800 } })).newPage();
await page.goto(base + '/portfolio');
const hero = page.locator('[data-portfolio-hero]');
const state = () => hero.evaluate((h) => [...h.querySelectorAll('[data-slide]')].map((s) => {
  const body = s.querySelector('.portfolio-hero__body');
  const cs = getComputedStyle(body);
  return { inert: s.inert, vis: getComputedStyle(s).visibility, op: cs.opacity, h: Math.round(body.getBoundingClientRect().height), anims: s.getAnimations({subtree:true}).length, tx: getComputedStyle(s).transform };
}));
let bad = 0;
async function check(label) {
  await page.waitForTimeout(700);
  const st = await state();
  const cur = st.find((s) => !s.inert);
  if (!cur || cur.op !== '1' || cur.h < 20 || cur.anims) { bad++; console.log('BAD', label, JSON.stringify(st)); }
}
await page.mouse.move(0, 0);
for (let i = 0; i < 60; i++) {
  const n = 1 + Math.floor(Math.random() * 4);
  for (let k = 0; k < n; k++) {
    await hero.locator(Math.random() < 0.6 ? '[data-next]' : '[data-prev]').click();
    await page.waitForTimeout(Math.floor(Math.random() * 500));
  }
  await check('rand' + i);
}
// 자동 넘김
await page.mouse.move(0, 0); await page.locator('h1').click();
for (let i = 0; i < 6; i++) { await page.waitForTimeout(7300); await check('auto' + i); }
console.log('bad', bad);
await b.close();
