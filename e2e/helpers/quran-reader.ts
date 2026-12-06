import { expect, type Page } from '@playwright/test';

export async function checkLargeReaderSettings(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

  await page.goto('/dev/quran/read');
  const rootSize = await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize));
  await expect(page.getByRole('button', { name: 'Page by page' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByText('Reading settings', { exact: true }).click();
  await page.getByLabel('Arabic text size', { exact: true }).selectOption('5');
  await expect(page.locator('[dir="rtl"][translate="no"]').first()).toBeVisible();
  expect(await fits()).toBe(true);

  await page.getByRole('button', { name: 'Verse by verse' }).click();
  await page.getByLabel('Show translation', { exact: true }).check();
  await page.getByLabel('Translation text size', { exact: true }).selectOption('5');
  await page.getByLabel('Arabic script', { exact: true }).selectOption('indopak');
  await expect(page.getByText('Say: He is Allah, the One.')).toHaveCSS('font-size', rootSize * 1.5 + 'px');
  await expect(page.locator('[dir="rtl"][translate="no"]').first()).toHaveCSS('font-size', rootSize * 2.5 + 'px');
  for (const field of await page.locator('select:visible, input:visible').all()) {
    expect(await field.evaluate((node) => parseFloat(getComputedStyle(node).fontSize))).toBeGreaterThanOrEqual(16);
  }
  await page.getByRole('button', { name: 'Continue to next page' }).click();
  await expect(page.getByRole('list', { name: 'Page 604 ayat' })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Page 1 ayat' })).toBeVisible();
  expect(await fits()).toBe(true);
  await page.getByRole('button', { name: 'Done reading · log 2 pages' }).click();
  await expect(page.getByText('Reading saved.')).toBeVisible();
  expect(errors).toEqual([]);
}
