import { test as base } from '@playwright/test';

import { docker } from './stack';

// Attaches recent service logs to a failed test that ran against the isolated stack.
export const test = base.extend<{ serviceLogs: void }>({
  serviceLogs: [
    // oxlint-disable-next-line no-empty-pattern -- Playwright requires a destructured first argument.
    async ({}, use, testInfo) => {
      await use();
      if (process.env.E2E_PROJECT && testInfo.status !== testInfo.expectedStatus) {
        await testInfo.attach('service-logs', {
          body: docker('logs', '--tail=80', 'web', 'worker', 'mock-model'),
          contentType: 'text/plain',
        });
      }
    },
    { auto: true },
  ],
});

export { expect } from '@playwright/test';
