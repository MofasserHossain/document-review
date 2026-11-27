import { defineConfig } from '@playwright/test';

// Checks a stack that is already running with a real provider key, such as `docker compose up`.
// It makes live model calls and leaves its documents in that stack.
process.env.E2E_BASE_URL ??= process.env.REVIEW_URL ?? 'http://localhost:3000';

export default defineConfig({
  testDir: './live',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 300_000,
  expect: { timeout: 30_000 },
  reporter: 'list',
});
