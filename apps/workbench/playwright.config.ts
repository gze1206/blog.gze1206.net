import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  retries: 0,
  reporter: 'list',
  use: {
    baseURL: 'http://127.0.0.1:4174',
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    {
      command: 'npx tsx e2e/fixture-server.ts',
      url: 'http://127.0.0.1:4174',
      reuseExistingServer: false,
      timeout: 30_000,
    },
    {
      command: 'WB_E2E_PORT=4175 WB_E2E_OVERFLOW=1 npx tsx e2e/fixture-server.ts',
      url: 'http://127.0.0.1:4175',
      reuseExistingServer: false,
      timeout: 30_000,
    },
    {
      command: 'WB_E2E_PORT=4176 npx tsx e2e/fixture-server.ts',
      url: 'http://127.0.0.1:4176',
      reuseExistingServer: false,
      timeout: 30_000,
    },
  ],
});
