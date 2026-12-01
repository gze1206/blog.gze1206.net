import { webkit, firefox } from '@playwright/test';
const engine = process.argv[2] === 'firefox' ? firefox : webkit;
const base = 'https://gze1206.net';
const b = await engine.launch();
const state = (hero) => hero.evaluate((h) => [...h.querySelectorAll('[data-slide]')].map((s) => {
  const body = s.querySelector('.portfolio-hero__body');
  return { inert: s.inert, vis: getComputedStyle(s).visibility, op: getComputedStyle(body).opacity, h: Math.round(body.getBoundingClientRect().height), a: s.getAnimations({subtree:true}).length, inline: s.getAttribute('style') };
}));
for (const [name, opts] of [['normal', {}], ['reduced', { reducedMotion: 'reduce' }]]) {
  const page = await (await b.newContext({ viewport: { width: 1366, height: 800 }, ...opts })).newPage();
  await page.goto(base + '/portfolio/');
  const hero = page.locator('[data-portfolio-hero]');
  let bad = 0;
  const check = async (l) => { await page.waitForTimeout(800); const st = await state(hero); const cur = st.find((s) => !s.inert); if (!cur || cur.op !== '1' || cur.h < 20 || cur.a || st.filter((s)=>s.vis==='visible').length!==1) { bad++; console.log(name, 'BAD', l, JSON.stringify(st)); } };
  await page.mouse.move(0, 0);
  if (name === 'reduced') await hero.locator('[data-pause]').click();
  for (let i = 0; i < 12; i++) {
    const n = 1 + Math.floor(Math.random() * 4);
    for (let k = 0; k < n; k++) { await hero.locator(Math.random() < 0.6 ? '[data-next]' : '[data-prev]').click(); await page.waitForTimeout(Math.floor(Math.random() * 450)); }
    await check('r' + i);
  }
  // 탭 숨김 모의: 전환 도중 숨겼다가 복귀
  for (let i = 0; i < 2; i++) {
    await hero.locator('[data-next]').click();
    await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); });
    await page.waitForTimeout(1500);
    await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => false }); document.dispatchEvent(new Event('visibilitychange')); });
    await check('hide' + i);
  }
  console.log(name, 'bad', bad);
}
await b.close();
