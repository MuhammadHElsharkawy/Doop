import { defineConfig } from '@playwright/test';
export default defineConfig({
  testMatch: 'fallback.check.ts',
  timeout: 90_000,
  workers: 1,
  use: { trace: 'retain-on-failure' },
  projects: [
    { name: 'chromium', use: { browserName: 'chromium' } },
    { name: 'webkit', use: { browserName: 'webkit' } },
    { name: 'firefox', use: { browserName: 'firefox' } },
  ],
});
