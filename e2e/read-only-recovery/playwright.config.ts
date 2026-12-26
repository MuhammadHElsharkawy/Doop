import { defineConfig } from '@playwright/test';

export default defineConfig({
  testMatch: 'recovery.check.ts',
  timeout: 120_000,
  use: { trace: 'retain-on-failure' },
  projects: [
    { name: 'chromium', use: { browserName: 'chromium' } },
    { name: 'webkit', use: { browserName: 'webkit' } },
    { name: 'firefox', use: { browserName: 'firefox' } },
  ],
});
