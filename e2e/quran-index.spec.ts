import { expect, test } from '@playwright/test';

test('finds a surah, juz, page and ayah without moving tracked reading', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });

  await page.goto('/dev/quran/read');
  await page.getByRole('button', { name: 'Index', exact: true }).click();
  await page.getByLabel('Find a surah', { exact: true }).fill('1');
  await expect(page.getByRole('tabpanel', { name: 'Surahs' }).getByRole('link')).toHaveCount(1);
  await page.getByRole('link', { name: /1\. Al-Fati/ }).click();
  await expect(page.getByRole('region', { name: 'Mushaf page 1' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Previous page' })).toBeDisabled();
  await expect(page.getByRole('button', { name: /Done reading/ })).toHaveCount(0);

  await page.getByRole('button', { name: 'Index', exact: true }).click();
  await page.getByRole('tab', { name: 'Juz', exact: true }).click();
  await expect(page.getByRole('link', { name: 'Juz 30 · Page 582' })).toHaveAttribute('href', /page=582$/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

  await page.getByRole('tab', { name: 'Pages' }).click();
  await page.getByLabel('Page number', { exact: true }).fill('605');
  await page.getByRole('button', { name: 'Go to page' }).click();
  await expect(page.getByRole('alert')).toHaveText('Enter a page from 1 to 604.');
  await page.getByLabel('Page number', { exact: true }).fill('604');
  await page.getByRole('button', { name: 'Go to page' }).click();
  await expect(page.getByText(/^(.+ · Juz 30 · Page 604|Pages 603–604 of 604( · Juz 30)?)$/) /* 603|604 is the spread on wide screens */).toBeVisible();
  await expect(page.getByRole('button', { name: 'Next page' })).toBeDisabled();

  await page.getByRole('button', { name: 'Index', exact: true }).click();
  await page.getByRole('tab', { name: 'Pages' }).click();
  await page.getByLabel('Ayah reference', { exact: true }).fill('1:2');
  await page.getByRole('button', { name: 'Go to ayah' }).click();
  const sheet = page.getByRole('dialog', { name: 'Al-Fatihah, ayah 2' });
  await expect(sheet).toBeVisible();
  await sheet.getByRole('button', { name: 'Close' }).click();
  await page.getByRole('link', { name: 'Resume at page 604' }).click();
  await expect(page.getByRole('button', { name: /Done reading/ })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(errors).toEqual([]);
});
