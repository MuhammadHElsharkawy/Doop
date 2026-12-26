import { defineConfig } from '@playwright/test';

export default defineConfig({
  testMatch: 'measurable-backup.check.ts',
  timeout: 60_000,
  use: { trace: 'retain-on-failure' },
  projects: [
    { name: 'chromium', use: { browserName: 'chromium' } },
    { name: 'webkit', use: { browserName: 'webkit' } },
  ],
});
