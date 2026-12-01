// 스크롤 등장 전후 영상·접촉 시트(NOR-278). 사용: node capture-scroll.mjs <전 URL> <후 URL> <출력 디렉터리>
// 같은 스크립트 스크롤(초당 700px)을 두 주소에서 녹화하고 ffmpeg 로 나란히 붙인다(왼쪽 전, 오른쪽 후).
import { chromium } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, renameSync, rmSync } from 'node:fs';

const [before, after, out] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
const record = async (label, url) => {
  const dir = `${out}/.${label}`;
  rmSync(dir, { recursive: true, force: true });
  const context = await browser.newContext({
    viewport: { width: 800, height: 600 },
    recordVideo: { dir, size: { width: 800, height: 600 } },
  });
  const page = await context.newPage();
  await page.goto(url, { waitUntil: 'load' });
  await page.waitForTimeout(1200);
  await page.evaluate(
    () =>
      new Promise((resolve) => {
        const max = Math.min(document.documentElement.scrollHeight - innerHeight, 2400);
        let y = 0;
        let last = performance.now();
        const step = (now) => {
          y = Math.min(max, y + (700 * (now - last)) / 1000);
          last = now;
          window.scrollTo({ top: y, behavior: 'instant' });
          if (y < max) requestAnimationFrame(step);
          else setTimeout(resolve, 700);
        };
        requestAnimationFrame((t) => {
          last = t;
          requestAnimationFrame(step);
        });
      }),
  );
  await context.close();
  const file = readdirSync(dir).find((name) => name.endsWith('.webm'));
  renameSync(`${dir}/${file}`, `${out}/${label}.webm`);
  rmSync(dir, { recursive: true, force: true });
};
await record('before', before);
await record('after', after);
await browser.close();
const run = (args) => execFileSync('ffmpeg', ['-y', '-loglevel', 'error', ...args]);
run([
  '-i',
  `${out}/before.webm`,
  '-i',
  `${out}/after.webm`,
  '-filter_complex',
  'hstack=inputs=2',
  '-an',
  '-c:v',
  'libx264',
  '-crf',
  '34',
  '-pix_fmt',
  'yuv420p',
  `${out}/scroll-before-after.mp4`,
]);
// 접촉 시트: 0.4초마다 한 장, 왼쪽 전 · 오른쪽 후, 위에서 아래로.
run([
  '-i',
  `${out}/scroll-before-after.mp4`,
  '-vf',
  'fps=2.5,scale=640:-1,tile=2x6',
  '-frames:v',
  '1',
  `${out}/scroll-before-after.jpg`,
]);
rmSync(`${out}/before.webm`);
rmSync(`${out}/after.webm`);
