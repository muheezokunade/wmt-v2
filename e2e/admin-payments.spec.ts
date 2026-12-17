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

test('A-03: payment lists, filters and reference search fit, and a row opens the member in view', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  await page.goto('/dev/admin-payments');
  for (const name of ['All payments 6', 'Possible duplicates 1', 'Refunds 1', 'Disputes 1', 'Pending or failed 1']) {
    await page.getByRole('button', { name }).click();
    await expect(page.getByRole('region', { name: 'Payments', exact: true }).getByRole('button')).toHaveCount(name.startsWith('All') ? 6 : 1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  await page.getByRole('button', { name: 'All payments 6' }).click();
  await page.getByLabel('Find a member', { exact: true }).fill('fixture-second');
  await page.getByRole('button', { name: /Halimah.*Possible duplicate/ }).click();
  await expect(page.getByRole('heading', { name: 'Halimah', exact: true })).toBeInViewport();
  await expect(page.getByText('Possible duplicate payment.')).toHaveCount(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(errors).toEqual([]);
});
