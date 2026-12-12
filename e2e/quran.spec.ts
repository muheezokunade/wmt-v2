import { expect, test } from '@playwright/test';
import { checkLargeReaderSettings } from "./helpers/quran-reader";

test('Qur’an preview logs pages and opens the revision bank without sideways scroll', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });

  await page.goto('/dev/quran');
  // UI audit finding 38: the hero shows the page number alone, with "PAGE · JUZ …" as its label.
  const khatm = page.getByRole('region', { name: /^PAGE · JUZ \d+ OF 30$/ });
  await expect(khatm).toContainText('134');
  await page.getByRole('button', { name: 'Log today’s pages' }).click();
  await page.getByLabel('Pages read today', { exact: true }).fill('2');
  await page.getByRole('button', { name: 'Save pages' }).click();
  await expect(khatm).toContainText('136');
  await expect(page.getByRole('heading', { name: 'Qur’an Circle' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole('link', { name: 'Revision bank' }).click();
  await expect(page.getByText('Al-Mulk 10–12', { exact: true }).first()).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole('button', { name: 'Back' }).click();
  await page.getByRole('link', { name: 'Recitation checks' }).click();
  await expect(page.getByRole('heading', { name: 'Recitation check' })).toBeVisible();
  await expect(page.getByLabel('Recitation rating', { exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(errors).toEqual([]);
});

test('Mushaf opens inside Grow and logs pages across the khatm boundary', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });

  await page.goto('/dev/quran');
  await page.getByRole('link', { name: 'Open Mushaf' }).click();
  await expect(page.getByText(/^(Page 604 of 604 · Juz 30|Pages 603–604 of 604( · Juz 30)?)$/) /* 603|604 is the spread on wide screens */).toBeVisible();
  await expect(page.locator('[dir="rtl"][translate="no"]').first()).toBeVisible();
  // On wide screens page 604 shows with 603 beside it (an even page's spread); check 604 itself.
  const last = page.getByRole('region', { name: 'Mushaf page 604' });
  // Al-Ikhlas, al-Falaq and an-Nas each open with a banner and the basmalah (reviewer, 5 Dec).
  await expect(last.locator('[data-kind="surah"]')).toHaveCount(3);
  await expect(last.locator('[data-kind="bismillah"]')).toHaveCount(3);
  // Bug 5: the printed page is 15 rows (9 lines, 3 banners, 3 basmalah lines), and no line wraps.
  await expect(last.locator('[data-line]')).toHaveCount(9);
  expect(await last.evaluate((region) => [...region.querySelectorAll<HTMLElement>('[data-line]')]
    .filter((line) => line.getBoundingClientRect().height > parseFloat(getComputedStyle(line).fontSize) * 2.6).length)).toBe(0);
  expect(await last.evaluate((region) => region.querySelectorAll('[data-line], [data-kind]').length)).toBe(15);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

  await page.getByRole('button', { name: 'Next page' }).click();
  const first = page.getByRole('region', { name: 'Mushaf page 1' });
  await expect(first).toBeVisible();
  // Al-Fatiha: a banner only, since its first ayah is the basmalah.
  await expect(first.locator('[data-kind="surah"]')).toHaveCount(1);
  await expect(first.locator('[data-kind="bismillah"]')).toHaveCount(0);
  const wide = (page.viewportSize()?.width ?? 0) >= 1024;
  await page.getByRole('button', { name: 'Done reading · log ' + (wide ? 3 : 2) + ' pages' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Reading saved.' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(errors).toEqual([]);
});

test('Mushaf and verse layouts fit at the largest reading settings', async ({ page }) => {
  await checkLargeReaderSettings(page);
});

test('an ayah opens its sheet with translation and tafsir, and it fits the screen (G-16)', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/dev/quran/read');
  await page.locator('[data-key="113:1"]').first().click();
  const sheet = page.getByRole('dialog', { name: 'Ayah 113:1' });
  await expect(sheet).toBeVisible();
  await expect(sheet.getByText('Preview: the translation shows here.')).toBeVisible();
  await sheet.getByRole('button', { name: 'Ibn Kathir' }).click();
  await expect(sheet.getByText(/Preview: the tafsir of 113:1/)).toBeVisible();
  await expect(sheet.getByRole('button', { name: 'Add to revision bank' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await sheet.getByRole('button', { name: 'Close' }).click();
  await expect(sheet).toBeHidden();
  expect(errors).toEqual([]);
});

// Reviewer (6 Dec): verse mode shows the translation without opening Reading settings.
test('verse mode shows the translation by default', async ({ page }) => {
  await page.goto('/dev/quran/read');
  await page.getByRole('button', { name: 'Reading settings' }).click();
  await page.getByRole('radio', { name: 'Verse by verse' }).click();
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(page.getByText('Say: He is Allah, the One.')).toBeVisible();
});
