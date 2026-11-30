import { test as base } from '@playwright/test';
export { expect } from '@playwright/test';
export type { Locator, Page } from '@playwright/test';

/** 브라우저는 로컬 fixture 외부로 요청하지 않는다. */
export const test = base.extend({
  page: async ({ page }, use) => {
    await page.route('**/*', async (route) => {
      const url = new URL(route.request().url());
      if (url.hostname === '127.0.0.1' || url.hostname === 'localhost') await route.continue();
      else await route.abort('blockedbyclient');
    });
    await use(page);
  },
});
