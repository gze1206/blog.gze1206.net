import { expect, test } from '@playwright/test';

test('프로젝트와 공개 경력 상세를 양쪽 언어로 탐색한다', async ({ page }) => {
  await page.goto('/portfolio');
  await expect(page.getByText('대표 프로젝트')).toBeVisible();
  await page.getByRole('link', { name: 'Boss Toss', exact: true }).click();
  await expect(page).toHaveURL(/\/portfolio\/boss-toss$/u);
  await expect(page.getByRole('link', { name: '원본 영상 보기' })).toHaveAttribute(
    'href',
    'https://youtu.be/EXVeyw90joc',
  );
  await page.goto('/en/portfolio/boss-toss');
  await expect(page.getByRole('heading', { name: 'Boss Toss' })).toBeVisible();
  await page.goto('/experience/devcat');
  await expect(page.getByRole('heading', { name: '데브캣 (devCAT)' })).toBeVisible();
  await page.goto('/en/experience/devcat');
  await expect(page.getByRole('heading', { name: 'devCAT' })).toBeVisible();
});

test('소개 페이지가 실제 공개 PDF를 제공한다', async ({ page, request }) => {
  await page.goto('/about');
  await expect(page.getByRole('link', { name: '경력기술서 다운로드 (PDF) →' })).toHaveAttribute(
    'href',
    '/resume.pdf',
  );
  const response = await request.get('/resume.pdf');
  expect(response.ok()).toBe(true);
  expect(response.headers()['content-type']).toContain('application/pdf');
  expect((await response.body()).subarray(0, 5).toString()).toBe('%PDF-');
});

test('포트폴리오 목록과 상세에서 한국어와 영어 소개 링크 및 데모를 제공한다', async ({ page }) => {
  for (const path of [
    '/portfolio',
    '/en/portfolio',
    '/portfolio/glitch-trick',
    '/en/portfolio/glitch-trick',
  ]) {
    await page.goto(path);
    const link = page.getByRole('link', { name: 'Bezi jam #15', exact: true });
    await expect(link).toHaveAttribute('href', 'https://itch.io/jam/bezi-jam-15');
    if (path.endsWith('/glitch-trick')) {
      const description = page.locator('meta[name=description]');
      const og = page.locator('meta[property=\"og:description\"]');
      await expect(description).toHaveAttribute('content', /Bezi jam #15/u);
      await expect(description).not.toHaveAttribute('content', /\[Bezi jam #15\]/u);
      await expect(og).not.toHaveAttribute('content', /\[Bezi jam #15\]/u);
    }
    if (path.endsWith('/portfolio')) {
      await expect(page.getByRole('link', { name: /Glitch Trick (데모|Demo)/u })).toHaveAttribute(
        'href',
        'https://noru0806.itch.io/glitch-trick',
      );
    }
  }
});
