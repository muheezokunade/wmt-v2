import { defineConfig, devices } from '@playwright/test';

/**
 * QA-01: end-to-end checks against a pull request's preview (PREVIEW_URL, set by the deploy
 * workflow) at the three widths every screen is checked at: 390, 820 and 1440 px. Every main
 * screen is saved as a screenshot under test-results/screens/<width>/ for the reviewer.
 */
const baseURL = process.env.PREVIEW_URL ?? 'http://localhost:5173';

export default defineConfig({
  testDir: 'e2e',
  outputDir: 'test-results/output',
  timeout: 45_000,
  expect: { timeout: 15_000 },
  retries: process.env.CI ? 1 : 0,
  workers: 3,
  reporter: [['list'], ['html', { outputFolder: 'playwright-report', open: 'never' }], ['json', { outputFile: 'test-results/results.json' }]],
  use: { baseURL, trace: 'retain-on-failure', screenshot: 'only-on-failure', locale: 'en-GB', timezoneId: 'Africa/Lagos' },
  projects: [
    { name: '390', use: { browserName: 'chromium', viewport: { width: 390, height: 844 }, hasTouch: true } },
    { name: '820', use: { browserName: 'chromium', viewport: { width: 820, height: 1180 }, hasTouch: true } },
    { name: '1440', use: { browserName: 'chromium', viewport: { width: 1440, height: 900 } } },
    // Safari on an iPhone (WebKit, 390 wide), for the screens where iOS behaves differently (D-15:
    // pasting the sign-in code). Only the specs that ask for it.
    { name: 'iphone', testMatch: /\.iphone\.spec\.ts$/, use: { ...devices['iPhone 13'] } },
  ],
});
