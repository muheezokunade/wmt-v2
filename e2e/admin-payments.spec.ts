import { expect, test } from '@playwright/test';

test('admin payments fit and an early-exit fee can be recorded', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  await page.goto('/dev/admin-payments');
  await page.getByLabel('Find a member', { exact: true }).fill('Yus');
  await page.getByRole('button', { name: /Yusuf.*Past due/i }).click();
  await expect(page.getByRole('heading', { name: 'Early-exit charges' })).toBeVisible();
  await page.getByText('Record fee collected').click();
  await page.getByRole('textbox', { name: 'Payment reference' }).fill('fixture-exit');
  await page.getByRole('button', { name: 'Record collected fee' }).click();
  await expect(page.getByText('Collected · 18 Dec 2026')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(errors).toEqual([]);
});
