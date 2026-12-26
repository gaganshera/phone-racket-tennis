import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'tests', testMatch: '**/*.browser.ts', fullyParallel: true, workers: 3, timeout: 45_000,
  // The Mac's own Chrome, as in play.
  use: { channel: 'chrome', viewport: { width: 1400, height: 800 }, trace: 'retain-on-failure' },
});
