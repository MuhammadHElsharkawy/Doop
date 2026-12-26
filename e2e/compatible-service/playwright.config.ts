import { defineConfig } from '@playwright/test';
export default defineConfig({
  testMatch: 'service.check.ts',
  timeout: 100_000,
  use: { trace: 'retain-on-failure' },
  projects: (['chromium', 'webkit', 'firefox'] as const).map((browserName) => ({
    name: browserName,
    use: { browserName },
  })),
});
