import { expect, test } from '@playwright/test';

test('프로젝트와 공개 경력 상세를 양쪽 언어로 탐색한다', async ({ page }) => {
  await page.goto('/portfolio');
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
  await expect(page.getByRole('link', { name: '경력기술서 다운로드 (PDF)' })).toHaveAttribute(
    'href',
    '/resume.pdf',
  );
  const response = await request.get('/resume.pdf');
  expect(response.ok()).toBe(true);
  expect(response.headers()['content-type']).toContain('application/pdf');
  expect((await response.body()).subarray(0, 5).toString()).toBe('%PDF-');
});

test('포트폴리오 목록과 상세에서 한국어와 영어 소개 링크 및 플레이 링크를 제공한다', async ({
  page,
}) => {
  for (const path of [
    '/portfolio',
    '/en/portfolio',
    '/portfolio/glitch-trick',
    '/en/portfolio/glitch-trick',
  ]) {
    await page.goto(path);
    const link = page.getByRole('link', { name: 'Bezi jam #15', exact: true }).first();
    await expect(link).toHaveAttribute(
      'href',
      /^https:\/\/itch\.io\/jam\/bezi-jam-15\?utm_source=gze1206\.net&utm_medium=portfolio&utm_campaign=glitch-trick/u,
    );
    if (path.endsWith('/glitch-trick')) {
      const description = page.locator('meta[name=description]');
      const og = page.locator('meta[property="og:description"]');
      await expect(description).toHaveAttribute('content', /Bezi jam #15/u);
      await expect(description).not.toHaveAttribute('content', /\[Bezi jam #15\]/u);
      await expect(og).not.toHaveAttribute('content', /\[Bezi jam #15\]/u);
    }
    if (path.endsWith('/portfolio')) {
      await expect(
        page.getByRole('link', { name: /Glitch Trick (데모|Demo|플레이하기|Play)/u }),
      ).toHaveAttribute(
        'href',
        /^https:\/\/noru0806\.itch\.io\/glitch-trick\?utm_source=gze1206\.net&utm_medium=portfolio&utm_campaign=glitch-trick/u,
      );
    }
  }
});

for (const colorScheme of ['light', 'dark'] as const) {
  for (const path of ['/portfolio/glitch-trick', '/en/portfolio/glitch-trick']) {
    test(`NOR-280 AC-4: ${path} 개요의 링크는 본문과 구별되는 링크다 (${colorScheme})`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme });
      await page.goto(path);
      const overview = page.locator('#overview-heading + .detail__prose');
      const link = overview.getByRole('link', { name: 'Bezi jam #15', exact: true });
      await expect(link).toHaveAttribute(
        'href',
        /^https:\/\/itch\.io\/jam\/bezi-jam-15\?utm_source=gze1206\.net&utm_medium=portfolio&utm_campaign=glitch-trick/u,
      );
      const style = async (selector: ReturnType<typeof page.locator>) =>
        selector.evaluate((element) => {
          const computed = getComputedStyle(element);
          return { color: computed.color, decoration: computed.textDecorationLine };
        });
      const [linkStyle, proseStyle] = [await style(link), await style(overview)];
      expect(linkStyle.color).not.toBe(proseStyle.color);
      expect(linkStyle.decoration).toBe('underline');
      expect(proseStyle.decoration).not.toBe('underline');
    });
  }
}

for (const width of [360, 390]) {
  test(`NOR-282 AC-4: ${width}px 상세 메타 패널에서 괄호 덧말은 줄 하나에 온전히 있다`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/portfolio/glitch-trick');
    const team = page.locator('.meta-panel__row', { hasText: '1인 기획·개발' }).locator('dd');
    const result = await team.evaluate((element) => {
      const node = element.firstChild;
      const text = node?.textContent ?? '';
      const start = text.indexOf('(');
      const range = document.createRange();
      range.setStart(node as Node, start);
      range.setEnd(node as Node, text.length);
      const rows = new Set([...range.getClientRects()].map((rect) => Math.round(rect.top)));
      const page = document.scrollingElement as Element;
      return { rows: rows.size, overflow: page.scrollWidth - page.clientWidth };
    });
    expect(result.rows).toBe(1);
    expect(result.overflow).toBeLessThanOrEqual(0);
  });
}
