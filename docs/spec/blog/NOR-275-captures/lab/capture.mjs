// NOR-275 조정 전후 비교 캡처. 빌드에 포함되지 않는 로컬 도구다.
//
// 같은 문서 View Transition·CSS 전환·CSS 애니메이션을 데모 페이지(lab.html)에서 재현한다.
// 애니메이션을 일시정지하고 `currentTime` 을 STEP 간격으로 옮겨 가며 찍으므로 프레임이 결정적이다.
// 교차 문서 전환은 합성기가 프레임을 내보내지 않아 같은 CSS 를 같은 문서에서 돌려 대신한다.
//
// 사용: node capture.mjs <출력 디렉터리>
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../../../../..');
const require = createRequire(join(root, 'apps/blog/package.json'));
const { chromium } = require('@playwright/test');

const out = resolve(process.argv[2] ?? join(here, 'out'));
mkdirSync(out, { recursive: true });

const MARKER = '/* --- 모션 토큰과 전환';
const css = {
  before: readFileSync(join(here, 'before-motion.css'), 'utf8'),
  after: (() => {
    const all = readFileSync(join(root, 'apps/blog/src/styles/global.css'), 'utf8');
    return all.slice(all.indexOf(MARKER));
  })(),
};

const STEP = 40;
const SIZE = { width: 960, height: 520 };

/** 시나리오: 준비 → 시작 → (정지된 애니메이션 목록) */
const scenarios = {
  page: {
    title: '페이지 전환 + 공유 요소 모핑 (목록 → 상세)',
    until: 560,
    async start(page) {
      await page.evaluate(async () => {
        window.lab.prepare();
        const transition = document.startViewTransition(() => window.lab.toDetail());
        await transition.ready;
      });
    },
  },
  pageBack: {
    title: '페이지 전환 + 공유 요소 모핑 (상세 → 목록)',
    until: 560,
    async setup(page) {
      await page.evaluate(() => {
        window.lab.toDetail();
      });
    },
    async start(page) {
      await page.evaluate(async () => {
        const transition = document.startViewTransition(() => window.lab.reset());
        await transition.ready;
      });
    },
  },
  theme: {
    title: '테마 전환(교차 페이드)',
    until: 400,
    async start(page) {
      await page.evaluate(async () => {
        document.documentElement.dataset.vt = 'theme';
        const transition = document.startViewTransition(() => {
          document.documentElement.classList.toggle('dark');
        });
        await transition.ready;
      });
    },
  },
  search: {
    title: '검색 창 열기',
    until: 560,
    async start(page) {
      await page.evaluate(() => window.lab.openDialog());
    },
  },
  searchClose: {
    title: '검색 창 닫기',
    until: 360,
    async setup(page) {
      await page.evaluate(() => window.lab.openDialog());
      await page.waitForTimeout(900);
    },
    async start(page) {
      await page.evaluate(() => window.lab.closeDialog());
    },
  },
  reveal: {
    title: '스크롤 등장(카드 3장, 목록 안 간격)',
    until: 720,
    async setup(page, variant) {
      await page.evaluate(
        (delays) => {
          const cards = [...document.querySelectorAll('.portfolio-card')];
          cards.forEach((card) => {
            card.dataset.reveal = 'pending';
          });
          window.__delays = delays;
        },
        variant === 'before' ? [0, 40, 80] : [0, 45, 105],
      );
      await page.waitForTimeout(80);
    },
    async start(page) {
      await page.evaluate(() => {
        const cards = [...document.querySelectorAll('.portfolio-card')];
        cards.forEach((card, i) => {
          card.style.setProperty('--reveal-delay', `${window.__delays[i]}ms`);
          card.dataset.reveal = 'in';
        });
      });
    },
  },
  hoverOn: {
    title: '카드 호버 켜짐',
    until: 560,
    async start(page, _variant, cdp) {
      await forceHover(page, cdp, true);
    },
  },
  hoverOff: {
    title: '카드 호버 꺼짐',
    until: 560,
    async setup(page, _variant, cdp) {
      await forceHover(page, cdp, true);
      await page.waitForTimeout(900);
      await page.evaluate(() => document.getAnimations().forEach((a) => a.finish()));
    },
    async start(page, _variant, cdp) {
      await forceHover(page, cdp, false);
    },
  },
};

const hoverNodes = new WeakMap();
async function forceHover(page, cdp, on) {
  let nodeId = hoverNodes.get(cdp);
  if (nodeId === undefined) {
    const { root: doc } = await cdp.send('DOM.getDocument');
    ({ nodeId } = await cdp.send('DOM.querySelector', { nodeId: doc.nodeId, selector: '#card-1' }));
    hoverNodes.set(cdp, nodeId);
  }
  await cdp.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: on ? ['hover'] : [] });
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => done())));
}

const browser = await chromium.launch();
const report = {};

for (const [name, scenario] of Object.entries(scenarios)) {
  for (const variant of ['before', 'after']) {
    const context = await browser.newContext({ viewport: SIZE, deviceScaleFactor: 1 });
    const page = await context.newPage();
    await page.goto(`file://${join(here, 'lab.html')}`);
    await page.addStyleTag({ content: css[variant] });
    const cdp = await context.newCDPSession(page);
    await cdp.send('DOM.enable');
    await cdp.send('CSS.enable');
    await scenario.setup?.(page, variant, cdp);
    await scenario.start(page, variant, cdp);
    // 시작 직후 정지시키고 목록을 확보한다.
    const total = await page.evaluate(() => {
      const anims = document.getAnimations();
      window.__anims = anims;
      anims.forEach((a) => a.pause());
      return anims.reduce(
        (max, a) => Math.max(max, Number(a.effect?.getComputedTiming().endTime ?? 0)),
        0,
      );
    });
    const times = [];
    for (let t = 0; t <= scenario.until; t += STEP) times.push(t);
    for (const [i, t] of times.entries()) {
      await page.evaluate((time) => window.__anims.forEach((a) => (a.currentTime = time)), t);
      await page.screenshot({
        path: join(out, `${name}-${variant}-${String(i).padStart(2, '0')}.png`),
      });
    }
    report[`${name}-${variant}`] = { endTimeMs: Math.round(total), frames: times.length };
    await context.close();
  }
}
await browser.close();

// 전후 비교 프레임: HTML 시트를 만들고 시나리오마다 나란히 찍어 mp4 와 표(접촉 인쇄)를 만든다.
const sheetBrowser = await chromium.launch();
for (const [name, scenario] of Object.entries(scenarios)) {
  const count = report[`${name}-before`].frames;
  const context = await sheetBrowser.newContext({ viewport: { width: 1960, height: 600 } });
  const page = await context.newPage();
  const frameDir = join(out, `video-${name}`);
  mkdirSync(frameDir, { recursive: true });
  for (let i = 0; i < count; i += 1) {
    const idx = String(i).padStart(2, '0');
    const html = `<body style="margin:0;background:#111;color:#eee;font:600 20px system-ui">
      <div style="display:flex;gap:20px;padding:20px">
        ${['before', 'after']
          .map(
            (
              v,
            ) => `<div><div style="padding:0 0 8px">${v === 'before' ? '조정 전' : '조정 후'} · ${i * STEP}ms</div>
        <img src="${name}-${v}-${idx}.png" width="${SIZE.width}" height="${SIZE.height}"></div>`,
          )
          .join('')}
      </div></body>`;
    const sheetPath = join(out, `sheet-${name}.html`);
    writeFileSync(sheetPath, html);
    await page.goto(`file://${sheetPath}`);
    await page.waitForLoadState('load');
    await page.screenshot({ path: join(frameDir, `${idx}.png`) });
  }
  await context.close();
  // 슬로 모션 mp4 (40ms 간격 프레임을 10fps 로 재생하면 0.25 배속)
  const mp4 = join(out, `${name}-before-after.mp4`);
  spawnSync(
    'ffmpeg',
    [
      '-y',
      '-loglevel',
      'error',
      '-framerate',
      '10',
      '-i',
      join(frameDir, '%02d.png'),
      '-vf',
      'scale=1960:-2,format=yuv420p',
      '-c:v',
      'libx264',
      '-crf',
      '30',
      mp4,
    ],
    { stdio: 'inherit' },
  );
  // 접촉 인쇄: 일부 프레임을 세로로 쌓는다.
  void scenario;
}
await sheetBrowser.close();
writeFileSync(join(out, 'report.json'), `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify(report, null, 2));
