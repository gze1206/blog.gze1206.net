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
