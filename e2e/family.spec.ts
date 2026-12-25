import { existsSync, readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { freshCode } from './helpers/fresh-code';

// D-13 (done when: members post and read in their family thread; a nudge reaches the member once;
// a member quiet 2 days shows in the alert). e2e/setup-signup.mjs and e2e/setup-family.sql make a
// family of two on staging: Zaynab signs in; Hafsa has been a member 3 days without a tick.
const file = 'e2e/.auth/signup.json';
type Account = { email: string; code?: string };
const family = existsSync(file)
  ? (JSON.parse(readFileSync(file, 'utf8')) as { family?: { member: Account; quiet: Account } }).family ?? null
  : null;

test('family: a quiet member shows in the alert, one nudge goes (the next is refused), the thread keeps a post', async ({ page }, testInfo) => {
  test.skip(!family, 'needs the staging family pair (CI only)');
  test.skip(testInfo.project.name !== '390', 'runs once');
  // Sign-in, the family's live data and each nudge wait on staging, slow while many previews run:
  // three times the usual test time (#27, 12 Dec). A Playwright retry can't help here: the
  // sign-in code is one-use, so the first try has to be given the time it needs.
  test.slow();
  const { email } = family!.member;
  const code = await freshCode(email, 'magiclink', family!.member.code);

  await page.addInitScript((address) => {
    sessionStorage.setItem('wmt.signin.email', address);
    sessionStorage.setItem('wmt.signin.sent_at', String(Date.now()));
  }, email);
  await page.goto('/signin/code');
  await page.getByLabel('8-digit code', { exact: true }).fill(code);
  await expect(page).not.toHaveURL(/\/signin/, { timeout: 30_000 });

  await page.goto('/community/family');
  // COMMUNITY-LOOK: a quiet member is first in the list, with the button to check in.
  const quiet = page.getByRole('list', { name: 'Family members' }).getByRole('listitem').first();
  await expect(quiet).toContainText('Hafsa', { timeout: 30_000 });
  await expect(quiet).toContainText('Quiet for 3 days');

  // A nudge reaches her once; a second within 2 hours is refused (D-13: 2 hours apart, 3 a day).
  await quiet.getByRole('button', { name: 'Check in with Hafsa' }).click();
  await expect(page.getByText('Sent. They get a notification.')).toBeVisible();
  await quiet.getByRole('button', { name: 'Check in with Hafsa' }).click();
  await expect(page.getByText('You checked in less than 2 hours ago.')).toBeVisible();

  // The family thread keeps what she writes.
  const words = `Salaam family, e2e ${Date.now().toString(36)}`;
  // Wait for the post to be saved before reloading: a reload mid-request drops it (#184's CI, 12 Dec).
  const box = page.getByLabel('Message to your family');
  await box.fill(words);
  const saved = page.waitForResponse((r) => r.url().includes('/rpc/post_family_message'));
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  expect((await saved).ok()).toBe(true);
  await expect(box).toHaveValue('');
  const thread = page.getByRole('region', { name: 'Family chat' }).getByRole('listitem');
  await expect(thread.filter({ hasText: words })).toBeVisible();
  await page.reload();
  await expect(thread.filter({ hasText: words })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
