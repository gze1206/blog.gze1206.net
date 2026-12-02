import { expect, test } from '@playwright/test';

const source = 'utm_source=gze1206.net';
const play = (medium: string, tail = '') =>
  `https://noru0806.itch.io/glitch-trick?${source}&utm_medium=${medium}&utm_campaign=glitch-trick${tail}`;
const steam = (medium: string, tail = '') =>
  `https://store.steampowered.com/app/5151850/Boss_Toss/?${source}&utm_medium=${medium}&utm_campaign=boss-toss${tail}`;

test('GH-218 AC-7: 포트폴리오 상세의 게임 링크에 UTM 이 붙고 다른 링크는 그대로다', async ({
  page,
}) => {
  await page.goto('/portfolio/glitch-trick');
  await expect(page.locator('a[data-kind="play"]')).toHaveAttribute('href', play('portfolio'));
  await page.goto('/portfolio/boss-toss');
  await expect(page.locator('a[data-kind="store"]')).toHaveAttribute('href', steam('portfolio'));
  await expect(page.getByRole('link', { name: '원본 영상 보기' })).toHaveAttribute(
    'href',
    'https://youtu.be/EXVeyw90joc',
  );
});

test('GH-218 AC-7: 영문 상세와 목록 카드의 게임 링크에는 utm_content=en 이 붙는다', async ({
  page,
}) => {
  await page.goto('/en/portfolio/glitch-trick');
  await expect(page.locator('a[data-kind="play"]')).toHaveAttribute(
    'href',
    play('portfolio', '&utm_content=en'),
  );
  await page.goto('/en/portfolio');
  const boss = page.locator('.portfolio-card', { hasText: 'Boss Toss' }).first();
  await expect(boss.locator('a[data-kind="store"]')).toHaveAttribute(
    'href',
    steam('portfolio', '&utm_content=en'),
  );
  await page.goto('/portfolio');
  const glitch = page.locator('.portfolio-card', { hasText: 'Glitch Trick' }).first();
  await expect(glitch.locator('a[data-kind="play"]')).toHaveAttribute('href', play('portfolio'));
});

test('GH-218 AC-8: 경력기술서 PDF 의 링크 주석에 resume_pdf UTM 이 붙는다', async ({ request }) => {
  const response = await request.get('/resume.pdf');
  expect(response.ok()).toBe(true);
  const pdf = (await response.body()).toString('latin1');
  expect(pdf).toContain(`/URI (${play('resume_pdf')})`);
  expect(pdf).toContain(`/URI (${steam('resume_pdf')})`);
});
