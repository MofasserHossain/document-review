import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests',
  // One Compose stack serves every test, and several tests kill, flush or restart parts of it.
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: Boolean(process.env.CI),
  timeout: 240_000,
  expect: { timeout: 30_000 },
  reporter: process.env.CI ? 'github' : 'list',
  globalSetup: './global-setup.ts',
  globalTeardown: './global-teardown.ts',
  use: {
    viewport: { width: 1440, height: 1000 },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    // Full Chromium in headless mode. The default headless shell has no PDF viewer, so the review
    // page's PDF frame never finishes loading.
    channel: 'chromium',
    launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined },
  },
});
