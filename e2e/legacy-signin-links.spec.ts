import { expect, test } from '@playwright/test';
import { hasMember, signIn } from './support';

const legacyLinks = ['/signup', '/login', '/forgot-password'];

test('legacy sign-in links show the current sign-in screen', async ({ page }) => {
  for (const legacy of legacyLinks) {
    await page.goto(legacy);
    await expect(page).toHaveURL(/\/signin$/);
    await expect(page.getByRole('heading', { name: 'As salaamu alaykum' })).toBeVisible();
  }
});

test('staging members opening an old sign-in link reach Today', async ({ page }) => {
  test.skip(!hasMember(), 'No staging test member (e2e/setup-member.mjs has not run)');
  await signIn(page);
  for (const legacy of legacyLinks) {
    await page.goto(legacy);
    await expect(page).toHaveURL(/\/today$/);
  }
});
