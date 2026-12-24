import { expect, test } from '@playwright/test';

test('missed-day donation periods, history, and proof fit the viewport', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
  await page.goto('/dev/donations');
  await expect(page.getByRole('status')).toContainText('₦10,000');
  await page.getByRole('radio', { name: 'Today' }).click();
  await expect(page.getByRole('status')).toContainText('₦5,000');
  await page.getByRole('radio', { name: 'All time' }).click();
  await expect(page.getByRole('status')).toContainText('₦15,000');
  expect(await fits()).toBe(true);
  await page.getByRole('link', { name: 'History' }).click();
  await expect(page.getByRole('heading', { name: 'Donation history' })).toBeVisible();
  await expect(page.getByText(/Confirmed · Proof sent/)).toBeVisible();
  expect(await fits()).toBe(true);
  await page.getByRole('button', { name: 'Back' }).click();
  await page.getByRole('link', { name: 'I’ve paid: add proof' }).click();
  await expect(page.getByRole('heading', { name: 'Upload the proof' })).toBeVisible();
  expect(await fits()).toBe(true);
  expect(errors).toEqual([]);
});
