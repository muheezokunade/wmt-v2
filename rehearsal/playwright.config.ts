import { defineConfig, devices } from '@playwright/test';

// EVENING (Reviewer, #830 25 Dec): the evening of 30 December at 390, on a local Supabase only (evening-rehearsal.yml).
export default defineConfig({
  testDir: '.',
  testMatch: /evening\.spec\.ts$/,
  timeout: 300_000,
  expect: { timeout: 30_000 },
  workers: 1,
  retries: 0,
  reporter: [['list'], ['html', { open: 'never', outputFolder: `rehearsal-report/${process.env.EVE_TAG ?? 'walk'}` }]],
  use: { baseURL: process.env.PREVIEW_URL ?? 'http://127.0.0.1:8788', locale: 'en-GB', timezoneId: 'Africa/Lagos', screenshot: 'only-on-failure' },
  projects: [{ name: 'chromium-390', use: { ...devices['Desktop Chrome'], viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } }],
});
