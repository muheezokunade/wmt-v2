import { expect, test } from '@playwright/test';

test('returns to the last ayah and manages a private bookmark separately from reading', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });

  await page.goto('/dev/quran/read', { waitUntil: 'domcontentloaded' });
  await expect(page.getByText(/^(.+ · Juz 30 · Page 604|Pages 603–604 of 604( · Juz 30)?)$/) /* 603|604 is the spread on wide screens */).toBeVisible();
  await page.getByRole('button', { name: 'Next page' }).click();
  await expect(page.getByRole('region', { name: 'Mushaf page 1' })).toBeVisible();
  await page.locator('[data-ayah-end][data-key="1:2"]').first().click() /* G-15c c1: the ayah number opens the sheet */;
  const sheet = page.getByRole('dialog', { name: 'Al-Fatihah, ayah 2' });
  await sheet.getByRole('button', { name: 'Bookmark' }).click();
  await expect(sheet.getByRole('button', { name: 'Bookmark' })).toHaveAttribute('aria-pressed', 'true');
  await sheet.getByRole('button', { name: 'Close' }).click();
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

  await expect(page.getByText('You were last on page 1', { exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Open the Mushaf' }).click();
  await expect(sheet).toBeVisible();
  await sheet.getByRole('button', { name: 'Close' }).click();
  await expect(page.getByRole('button', { name: /Done reading/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Back', exact: true }).click();

  await page.getByRole('link', { name: 'Al-Fatihah, verse 2 · page 1' }).click();
  await sheet.getByRole('button', { name: 'Bookmark' }).click();
  await expect(sheet.getByRole('button', { name: 'Bookmark' })).toHaveAttribute('aria-pressed', 'false');
  await sheet.getByRole('button', { name: 'Close' }).click();
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Bookmarks' })).toHaveCount(0);
  expect(errors).toEqual([]);
});
