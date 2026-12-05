import { expect, test } from '@playwright/test';
import { checkLargeReaderSettings } from "./helpers/quran-reader";

test('Qur’an preview logs pages and opens the revision bank without sideways scroll', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });

  await page.goto('/dev/quran');
  await expect(page.getByText('Page 134')).toBeVisible();
  await page.getByRole('button', { name: 'Log today’s pages' }).click();
  await page.getByLabel('Pages read today').fill('2');
  await page.getByRole('button', { name: 'Save pages' }).click();
  await expect(page.getByText('Page 136')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Qur’an Circle' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole('link', { name: 'Revision bank' }).click();
  await expect(page.getByText('Al-Mulk 10–12', { exact: true }).first()).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole('button', { name: 'Back' }).click();
  await page.getByRole('link', { name: 'Recitation checks' }).click();
  await expect(page.getByRole('heading', { name: 'Recitation check' })).toBeVisible();
  await expect(page.getByLabel('Recitation rating')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(errors).toEqual([]);
});

test('Mushaf opens inside Grow and logs pages across the khatm boundary', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });

  await page.goto('/dev/quran');
  await page.getByRole('link', { name: 'Open Mushaf' }).click();
  await expect(page.getByText('Page 604 of 604 · Juz 30')).toBeVisible();
  await expect(page.locator('[dir="rtl"][translate="no"]').first()).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

  await page.getByRole('button', { name: 'Next page' }).click();
  await expect(page.getByText('Page 1 of 604 · Juz 1')).toBeVisible();
  await page.getByRole('button', { name: 'Done reading · log 2 pages' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Reading saved.' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(errors).toEqual([]);
});

test('Mushaf and verse layouts fit at the largest reading settings', async ({ page }) => {
  await checkLargeReaderSettings(page);
});
