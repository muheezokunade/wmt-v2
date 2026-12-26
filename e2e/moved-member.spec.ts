import { existsSync, readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { freshCode } from './helpers/fresh-code';

// D-11 (Reviewer, #27, 12 Dec): a member moved from the old app signs in for the first time.
// e2e/setup-signup.mjs and e2e/setup-moved.sql make them as the move does: an account they never
// made, a family, and a migration.id_map row. They see the short welcome: about me, the covenant,
// the family consent and their family; no focus, blockers or starter plan. Then the manifesto (MAN-01), once.
const file = 'e2e/.auth/signup.json';
const moved = existsSync(file)
  ? (JSON.parse(readFileSync(file, 'utf8')) as { moved?: { email: string; code: string; ready?: boolean } }).moved ?? null
  : null;

test('a member moved from the old app: code sign-in, about me, covenant, consent, their family, the manifesto once', async ({ page }, testInfo) => {
  test.skip(!moved, 'needs the staging moved member (CI only)');
  test.skip(!moved?.ready, 'from_old_app is not on staging yet (its migration applies on merge)');
  test.skip(testInfo.project.name !== '390', 'runs once');
  // Each welcome step saves to staging before the next screen, slow while many previews run:
  // three times the usual test time (#27, 12 Dec).
  test.slow();
  const { email } = moved!;
  const code = await freshCode(email, 'magiclink', moved!.code);

  await page.addInitScript((address) => {
    sessionStorage.setItem('wmt.signin.email', address);
    sessionStorage.setItem('wmt.signin.sent_at', String(Date.now()));
  }, email);
  await page.goto('/signin/code');
  await page.getByLabel('8-digit code', { exact: true }).fill(code);

  // No invite: the move already made them a member, so they go straight to their welcome.
  await expect(page).toHaveURL(/\/welcome\/1$/, { timeout: 60_000 });
  await expect(page.getByRole('heading', { name: 'Welcome back to WMT.' })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('img', { name: 'Step 1 of 3' })).toBeVisible();
  await expect(page.getByLabel('What should we call you?')).toHaveValue('Maryam');
  await expect(page.getByText('We have you as a Sister.')).toBeVisible();
  await expect(page.getByLabel('Your time zone')).toHaveValue('Africa/Lagos');
  await page.getByRole('checkbox', { name: /18 or over/ }).check();
  await page.getByRole('button', { name: 'Continue' }).click();

  await expect(page).toHaveURL(/\/welcome\/5$/, { timeout: 30_000 });
  await expect(page.getByRole('img', { name: 'Step 2 of 3' })).toBeVisible();
  await page.getByRole('checkbox', { name: /accept the WMT rules/ }).check();
  await page.getByRole('button', { name: /I commit/ }).click();

  await expect(page).toHaveURL(/\/welcome\/6$/, { timeout: 30_000 });
  await expect(page.getByRole('img', { name: 'Step 3 of 3' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Your family and your buddy will see your day.' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

  // MAN-01: the family, then the manifesto, the last step of joining. Its button finishes joining and stays on screen.
  await page.getByRole('button', { name: 'I agree, my family and buddy can see my day' }).click();
  await expect(page.getByRole('heading', { name: 'One final connection.' })).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page).toHaveURL(/\/welcome\/manifesto$/, { timeout: 30_000 });
  await expect(page.getByRole('heading', { level: 1, name: 'The WMT Manifesto' })).toBeVisible();
  const bismillah = page.getByRole('button', { name: "I've read it, Bismillah" });
  await expect(bismillah).toBeInViewport();
  await page.waitForTimeout(600); // as a person would: a quicker second tap on the same spot is ignored (lib/secondTap.ts)
  await bismillah.click();
  await expect(page).toHaveURL(/\/(community\/family|today)$/, { timeout: 30_000 });

  // Shown once: after a reload the welcome steps never come back, and the manifesto opens as a page to read again.
  await page.goto('/today');
  await expect(page).toHaveURL(/\/today$/, { timeout: 30_000 });
  await page.goto('/welcome/manifesto');
  await expect(page).toHaveURL(/\/you\/manifesto$/, { timeout: 30_000 });
  await expect(page.getByRole('button', { name: "I've read it, Bismillah" })).toHaveCount(0);
});
