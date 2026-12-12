import { expect, test } from '@playwright/test';

test('Money opens on the populated month and calculates zakat with a displayed source', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
  await page.goto('/dev/money');
  await expect(page.getByRole('combobox', { name: 'Month' })).toHaveValue('2026-11-01');
  await expect(page.getByText('₦184,500')).toBeVisible();
  expect(await fits()).toBe(true);

  await page.getByRole('link', { name: 'Add a transaction' }).click();
  await page.getByRole('radio', { name: 'Saved' }).check();
  await expect(page.getByRole('radio', { name: 'Emergency fund' })).toBeVisible();
  expect(await fits()).toBe(true);
  await page.getByRole('button', { name: 'Back' }).click();

  await page.getByRole('link', { name: /Zakat check/ }).click();
  await page.getByLabel('Savings to check (₦)', { exact: true }).fill('100000');
  await page.getByLabel('Price per gram of silver (₦)', { exact: true }).fill('100');
  await page.getByLabel('Price source', { exact: true }).fill('Example rate');
  await page.getByLabel('Has your zakat year ended?', { exact: true }).selectOption('yes');
  await page.getByRole('button', { name: 'Check zakat' }).click();
  await expect(page.getByRole('heading', { name: /₦2,500/ })).toBeVisible();
  await expect(page.getByText(/Price source: Example rate/)).toBeVisible();
  await expect(page.getByRole('link', { name: 'National Zakat Foundation' })).toBeVisible();
  expect(await fits()).toBe(true);
  for (const [label, heading] of [['Budget', 'Budget'], ['Plan', 'Plan'], ['Goals', 'Money goals']]) {
    await page.getByRole('button', { name: 'Back' }).click();
    await page.getByLabel('Money tools', { exact: true }).getByRole('link', { name: label, exact: true }).click();
    await expect(page.getByRole('heading', { name: heading, exact: true })).toBeVisible();
    expect(await fits()).toBe(true);
  }
  expect(errors).toEqual([]);
});
