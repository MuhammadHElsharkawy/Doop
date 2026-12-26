import { defineConfig } from '@playwright/test';
export default defineConfig({
  testMatch: 'staging.check.ts',
  timeout: 90_000,
  use: { trace: 'retain-on-failure' },
  projects: ['chromium', 'webkit', 'firefox'].map((browserName) => ({
    name: browserName,
    use: { browserName: browserName as 'chromium' | 'webkit' | 'firefox' },
  })),
});
