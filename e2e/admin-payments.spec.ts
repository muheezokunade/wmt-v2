import { expect, test } from '@playwright/test';
import { checkScreen, watch } from './support';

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

// REFUND-UI (second audit): the Worker refunds test payments only. With live keys the page gives Paystack's steps instead.
for (const look of ['plain', 'dawn', 'dusk'] as const) {
  test(`REFUND-UI: live payments show the steps in Paystack, not a button that fails, in ${look}`, async ({ page }, testInfo) => {
    const seen = watch(page);
    await page.addInitScript((choice) => window.localStorage.setItem('wmt.look', choice), look);
    await page.goto('/dev/admin-payments?live');
    const showing = (await page.locator('html').getAttribute('data-look')) ?? 'plain';
    test.skip(look !== 'plain' && showing !== look, 'this build has Looks off (VITE_LOOKS), so only Plain shows');
    await page.getByLabel('Find a member', { exact: true }).fill('Hal');
    await page.getByRole('button', { name: /Halimah/ }).click();
    await expect(page.getByText('Refund payment')).toHaveCount(0);
    await page.getByText('How to refund this in Paystack').first().click();
    const steps = page.getByRole('list', { name: 'Refund steps' }).first();
    await expect(steps.getByRole('listitem')).toHaveCount(4);
    await expect(steps.getByRole('link', { name: 'Paystack' })).toHaveAttribute('href', 'https://dashboard.paystack.com/#/transactions');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await checkScreen(page, testInfo, seen, `refund-steps-${look}`, 'Payments');
  });
}
