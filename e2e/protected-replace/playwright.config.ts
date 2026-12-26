import { defineConfig } from '@playwright/test';

export default defineConfig({
  testMatch: 'protected-replace.spec.ts',
  use: { trace: 'retain-on-failure' },
  projects: [
    { name: 'chromium-desktop', use: { browserName: 'chromium' } },
    {
      name: 'chromium-mobile',
      use: {
        browserName: 'chromium',
        viewport: { width: 320, height: 640 },
        isMobile: true,
        hasTouch: true,
      },
    },
    { name: 'firefox-desktop', use: { browserName: 'firefox' } },
    {
      name: 'webkit-mobile',
      use: { browserName: 'webkit', viewport: { width: 390, height: 844 } },
    },
  ],
});
