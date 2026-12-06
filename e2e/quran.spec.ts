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
  // Al-Ikhlas, al-Falaq and an-Nas each open with a banner and the basmalah (reviewer, 5 Dec).
  await expect(page.locator('[data-kind="surah"]')).toHaveCount(3);
  await expect(page.locator('[data-kind="bismillah"]')).toHaveCount(3);
  // Bug 5: the printed page is 15 rows (9 lines, 3 banners, 3 basmalah lines), and no line wraps.
  await expect(page.locator('[data-line]')).toHaveCount(9);
  expect(await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('[data-line]')]
    .filter((line) => line.getBoundingClientRect().height > parseFloat(getComputedStyle(line).fontSize) * 2.6).length)).toBe(0);
  expect(await page.evaluate(() => document.querySelectorAll('[data-line], [data-kind]').length)).toBe(15);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

  await page.getByRole('button', { name: 'Next page' }).click();
  await expect(page.getByText('Page 1 of 604 · Juz 1')).toBeVisible();
  // Al-Fatiha: a banner only, since its first ayah is the basmalah.
  await expect(page.locator('[data-kind="surah"]')).toHaveCount(1);
  await expect(page.locator('[data-kind="bismillah"]')).toHaveCount(0);
  await page.getByRole('button', { name: 'Done reading · log 2 pages' }).click();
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
  await page.locator('[data-ayah-end][data-key="113:1"]').click();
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

// G-15c c1: nothing but the page while reading; Translation only; sepia and dark.
test('reading view: tap to hide the controls, Translation only, and dark', async ({ page }) => {
  await page.goto('/dev/quran/read');
  await expect(page.getByText('Al-Ikhlas · Juz 30 · Page 604')).toBeVisible();
  await page.locator('[data-line] [data-key]:not([data-ayah-end])').first().click();
  await expect(page.getByRole('button', { name: 'Show controls' })).toBeVisible();
  await expect(page.locator('h1')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Play recitation/ })).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole('button', { name: 'Show controls' }).click();
  await expect(page.locator('h1')).toHaveText('Mushaf');

  await page.getByRole('button', { name: 'Translation only' }).click();
  await expect(page.getByLabel('Page 604 translation')).toContainText('Say: He is Allah, the One.');
  await page.getByText('Reading settings', { exact: true }).click();
  await page.getByLabel('Theme').selectOption('dark');
  expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(21, 24, 28)');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

// G-15c c2: listening for hifz (repeat, range, speed) fits every screen.
test('listening: repeat an ayah, loop a range, change the speed', async ({ page }) => {
  await page.goto('/dev/quran/read');
  await page.getByLabel('Repeat each ayah').selectOption('3');
  await page.getByLabel('Repeat ayat from').selectOption({ label: '113:1' });
  await expect(page.getByLabel('Repeat ayat to')).toBeVisible();
  await page.getByLabel('Repeat ayat to').selectOption({ label: '113:5' });
  await page.getByLabel('Speed').selectOption('1.25');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

// Reviewer (6 Dec): verse mode shows the translation without opening Reading settings.
test('verse mode shows the translation by default', async ({ page }) => {
  await page.goto('/dev/quran/read');
  await page.getByRole('button', { name: 'Verse by verse' }).click();
  await expect(page.getByText('Say: He is Allah, the One.')).toBeVisible();
});
