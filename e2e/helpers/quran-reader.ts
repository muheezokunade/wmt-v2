import { expect, type Page } from '@playwright/test';

export async function checkLargeReaderSettings(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

  await page.goto('/dev/quran/read');
  const rootSize = await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize));
  // UI audit finding 10: mode and settings live in one sheet behind the header's settings button.
  const settings = page.getByRole('dialog', { name: 'Reading settings' });
  await page.getByRole('button', { name: 'Reading settings' }).click();
  await expect(settings.getByRole('radio', { name: 'Page by page' })).toHaveAttribute('aria-checked', 'true');
  await settings.getByLabel('Arabic text size', { exact: true }).selectOption('5');
  await settings.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(page.locator('[dir="rtl"][translate="no"]').first()).toBeVisible();
  expect(await fits()).toBe(true);

  await page.getByRole('button', { name: 'Reading settings' }).click();
  await settings.getByRole('radio', { name: 'Verse by verse' }).click();
  await settings.getByLabel('Show translation', { exact: true }).check();
  await settings.getByLabel('Translation text size', { exact: true }).selectOption('5');
  await settings.getByLabel('Arabic script', { exact: true }).selectOption('indopak');
  for (const field of await settings.locator('select:visible, input:visible').all()) {
    expect(await field.evaluate((node) => parseFloat(getComputedStyle(node).fontSize))).toBeGreaterThanOrEqual(16);
  }
  await settings.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(page.getByText('Preview: the translation of 112:1 shows here.')).toHaveCSS('font-size', rootSize * 1.5 + 'px');
  // WebKit reports 2.6rem as 41.599998px, so compare within a tenth of a pixel.
  await expect.poll(() => page.locator('[dir="rtl"][translate="no"]').first().evaluate((node) => parseFloat(getComputedStyle(node).fontSize)))
    .toBeCloseTo(rootSize * 2.6, 1);
  await page.getByRole('button', { name: 'Continue to next page' }).click();
  await expect(page.getByRole('list', { name: 'Page 604 ayat' })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Page 1 ayat' })).toBeVisible();
  expect(await fits()).toBe(true);
  await page.getByRole('button', { name: 'Done reading · log 2 pages' }).click();
  await expect(page.getByText('Reading saved.')).toBeVisible();
  expect(errors).toEqual([]);
}
