import { defineConfig } from '@playwright/test';

export default defineConfig({
  testMatch: 'legacy-cutover.check.ts',
  timeout: 60_000,
  use: { trace: 'retain-on-failure' },
  projects: [
    { name: 'chromium', use: { browserName: 'chromium' } },
    { name: 'firefox', use: { browserName: 'firefox' } },
    { name: 'webkit', use: { browserName: 'webkit' } },
  ],
});
