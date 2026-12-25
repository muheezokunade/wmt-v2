import { defineConfig, devices } from '@playwright/test';

// SATURDAY (Reviewer, #830 25 Dec): the morning sign-ups open, as a new member, on a local Supabase only.
// Chromium and Safari's engine (WebKit), at 390 and 360. Run by .github/workflows/saturday-rehearsal.yml.
const baseURL = process.env.PREVIEW_URL ?? 'http://127.0.0.1:8788';
const phone = (width: number) => ({ viewport: { width, height: width === 390 ? 844 : 780 }, isMobile: true, hasTouch: true });

export default defineConfig({
  testDir: '.',
  testMatch: /\.spec\.ts$/,
  timeout: 240_000,
  expect: { timeout: 20_000 },
  workers: 2,
  retries: 0,
  reporter: [['list'], ['github'], ['html', { open: 'never', outputFolder: 'rehearsal-report' }]],
  use: { baseURL, trace: 'retain-on-failure', screenshot: 'only-on-failure', locale: 'en-GB', timezoneId: 'Africa/Lagos' },
  projects: [
    { name: 'chromium-390', use: { ...devices['Desktop Chrome'], ...phone(390) } },
    { name: 'chromium-360', use: { ...devices['Desktop Chrome'], ...phone(360) } },
    { name: 'webkit-390', use: { ...devices['iPhone 13'], ...phone(390) } },
    { name: 'webkit-360', use: { ...devices['iPhone 13'], ...phone(360) } },
  ],
});
