import { existsSync, readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { freshCode } from './helpers/fresh-code';

// Queue item 7 (#27, 12 Dec): a brand-new member signs up on staging and reaches the welcome screen,
// the way a new member does: the invite link, the 8-digit code, joining the Space, the first days.
// e2e/setup-signup.mjs makes the address, its code (no email sent) and a one-use invite.
const file = 'e2e/.auth/signup.json';
const signup = existsSync(file)
  ? (JSON.parse(readFileSync(file, 'utf8')) as { email: string; code: string; invite: string })
  : null;

test('a brand-new email user signs up from an invite and reaches the welcome screen', async ({ page }, testInfo) => {
  test.skip(!signup, 'needs the staging sign-up member (CI only)');
  test.skip(testInfo.project.name !== '390', 'runs once');
  // Joining from an invite and loading the first welcome screen waits on staging, which is slow
  // while many previews run: three times the usual test time (#27, 12 Dec).
  test.slow();
  const { email, invite } = signup!;
  const code = await freshCode(email, 'signup', signup!.code);

  // The code screen reads the address from this tab, as "Send me a code" leaves it.
  await page.addInitScript((address) => {
    sessionStorage.setItem('wmt.signin.email', address);
    sessionStorage.setItem('wmt.signin.sent_at', String(Date.now()));
  }, email);

  // Signed out, the invite link sends the visitor to sign in and remembers where they were going.
  await page.goto('/invite/' + encodeURIComponent(invite));
  await expect(page).toHaveURL(/\/signin$/);
  await page.goto('/signin/code');
  await page.getByLabel('8-digit code', { exact: true }).fill(code);

  // Signed in: they join the Space from the invite, and a new member starts on the welcome screens.
  await expect(page).toHaveURL(/\/welcome\/\d+$/, { timeout: 60_000 });
  await expect(page.locator('h1').first()).toBeVisible({ timeout: 30_000 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
