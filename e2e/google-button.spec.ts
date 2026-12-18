import { expect, test } from '@playwright/test';

// B-17 route D: Google's own sign-in button. The first test runs in the normal build (switch off, as every PR
// preview and production until Muheez turns it on). The other two need a build with the switch on and a made-up
// client ID: e2e-local's "B-17" step sets GOOGLE_BUTTON_ON. Nothing here reaches Google.
const GOOGLE = 'https://accounts.google.com/**';

test('B-17: switched off, the sign-in page keeps today\'s Google button and never asks Google for its script', async ({ page }) => {
  test.skip(process.env.GOOGLE_BUTTON_ON === '1', 'this build has the switch on');
  const asked: string[] = [];
  page.on('request', (request) => { if (request.url().startsWith('https://accounts.google.com/')) asked.push(request.url()); });
  await page.goto('/signin');
  await expect(page.getByRole('heading', { name: 'As salaamu alaykum' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Continue with Google' })).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Send me a code' })).toBeEnabled();
  await page.waitForTimeout(500);
  expect(asked).toEqual([]);
});

test('B-17: switched on with Google\'s script blocked, today\'s button stays and the page still works', async ({ page }) => {
  test.skip(process.env.GOOGLE_BUTTON_ON !== '1', 'needs a build with the Google button switched on');
  let asked = 0;
  await page.route(GOOGLE, (route) => { asked += 1; return route.abort('blockedbyclient'); });
  await page.goto('/signin');
  await expect(page.getByRole('heading', { name: 'As salaamu alaykum' })).toBeVisible();
  await expect.poll(() => asked).toBeGreaterThan(0);
  await expect(page.getByRole('button', { name: 'Continue with Google' })).toBeEnabled();
  await expect(page.locator('[data-google-button]')).toBeHidden();
  await page.getByLabel('Email').fill('someone@example.test');
  await expect(page.getByRole('button', { name: 'Send me a code' })).toBeEnabled();
});

test('B-17: switched on, Google\'s button takes the place of today\'s, with a hashed nonce', async ({ page }) => {
  test.skip(process.env.GOOGLE_BUTTON_ON !== '1', 'needs a build with the Google button switched on');
  // A stand-in for Google's script: it keeps what the page set up and draws a button.
  await page.route(GOOGLE, (route) => route.fulfill({
    contentType: 'text/javascript',
    body: `window.google = { accounts: { id: {
      initialize(config) { (window.__googleConfigs ||= []).push({ client_id: config.client_id, nonce: config.nonce, ux_mode: config.ux_mode }); },
      renderButton(parent) { const b = document.createElement('button'); b.textContent = 'Sign in with Google (stand-in)'; parent.appendChild(b); },
    } } };`,
  }));
  await page.goto('/signin');
  await expect(page.getByRole('button', { name: 'Sign in with Google (stand-in)' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Continue with Google' })).toHaveCount(0);
  const configs = await page.evaluate(() => (window as unknown as { __googleConfigs: { client_id: string; nonce: string; ux_mode: string }[] }).__googleConfigs);
  expect(configs).toHaveLength(1);
  expect(configs[0]!.client_id).toMatch(/\.apps\.googleusercontent\.com$/);
  expect(configs[0]!.nonce).toMatch(/^[0-9a-f]{64}$/);
  expect(configs[0]!.ux_mode).toBe('popup');
});
