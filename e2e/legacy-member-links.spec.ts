import { expect, test } from '@playwright/test';
import { hasMember, signIn } from './support';

const legacyLinks = [
  ['/dashboard', '/today'],
  ['/checklist', '/today'],
  ['/finance', '/grow/money'],
  ['/finance/budget', '/grow/money'],
  ['/more', '/you'],
] as const;

test('signed-out legacy member links use the normal sign-in gate', async ({ page }) => {
  for (const [legacy] of legacyLinks) {
    await page.goto(legacy);
    await expect(page).toHaveURL(/\/signin$/);
    expect(await page.evaluate(() => sessionStorage.getItem('wmt.next'))).toBe(legacy);
  }
});

test('staging test member bookmarks reach the current screens', async ({ page }) => {
  test.skip(!hasMember(), 'No staging test member (e2e/setup-member.mjs has not run)');
  await signIn(page);
  for (const [legacy, destination] of legacyLinks) {
    await page.goto(legacy);
    await expect(page).toHaveURL(new RegExp(destination + '$'));
  }
});
