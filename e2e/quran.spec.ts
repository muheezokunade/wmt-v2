import { expect, test } from '@playwright/test';
import { checkLargeReaderSettings } from "./helpers/quran-reader";

test('Qur’an preview logs pages and opens the revision bank without sideways scroll', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });

  await page.goto('/dev/quran');
  // UI audit finding 38: the hero shows the page number, with "YOUR KHATM · JUZ …" as its label.
  const khatm = page.getByRole('region', { name: /^YOUR KHATM · JUZ \d+ OF 30$/ });
  await expect(khatm).toContainText('134');
  await page.getByRole('button', { name: 'Log pages read elsewhere' }).click();
  await page.getByLabel('Pages read today', { exact: true }).fill('2');
  await page.getByRole('button', { name: 'Save pages' }).click();
  await expect(khatm).toContainText('136');
  await expect(page.getByRole('heading', { name: 'Your Qur’an circle' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole('link', { name: /^Revision/ }).click();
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
  await page.getByRole('link', { name: 'Open the Mushaf' }).click();
  await expect(page.getByText(/^(.+ · Juz 30 · Page 604|Pages 603–604 of 604( · Juz 30)?)$/) /* 603|604 is the spread on wide screens */).toBeVisible();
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
  // G-15c c1: on the printed page the ayah-number marker opens the sheet; other taps hide the controls.
  await page.locator('[data-ayah-end][data-key="113:1"]').first().click();
  const sheet = page.getByRole('dialog', { name: 'Al-Falaq, ayah 1' });
  await expect(sheet).toBeVisible();
  await expect(sheet.getByText('Preview: the translation shows here.')).toBeVisible();
  await sheet.getByRole('button', { name: 'Tafsir' }).click();
  await expect(sheet.getByText(/Preview: the tafsir of 113:1/)).toBeVisible();
  await expect(sheet.getByRole('button', { name: 'Save for revision' })).toBeVisible();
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
  await expect(page.getByText('Preview: the translation of 112:1 shows here.')).toBeVisible();
});

// G-15c c1: nothing but the page while reading; Translation only; sepia and dark; the screen kept awake.
test('reading view: tap to hide the controls, Translation only, and dark', async ({ page }) => {
  await page.goto('/dev/quran/read');
  await expect(page.getByText(/^.+ · Juz \d+ · Page \d+$|^Pages \d+–\d+ of 604( · Juz \d+)?$/).first()).toBeVisible();
  await page.locator('[data-line] [data-key]:not([data-ayah-end])').first().click();
  await expect(page.getByRole('button', { name: 'Show controls' })).toBeVisible();
  await expect(page.locator('h1')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Done reading/ })).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole('button', { name: 'Show controls' }).click();
  await expect(page.locator('h1')).toHaveText('Mushaf');

  await page.getByRole('button', { name: 'Reading settings' }).click();
  const settings = page.getByRole('dialog', { name: 'Reading settings' });
  await settings.getByRole('radio', { name: 'Translation only' }).click();
  await settings.getByLabel('Theme', { exact: true }).selectOption('dark');
  await settings.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(page.getByLabel(/^Page \d+ translation$/).first()).toContainText('Preview: the translation of 112:1 shows here.');
  // What's behind the words: the whole page in Plain, the card they're on in Dawn and Dusk (Dusk's own card colour, M-44).
  const dusk = await page.evaluate(() => document.documentElement.dataset.look === 'dusk');
  expect(await page.getByLabel(/^Page \d+ translation$/).first().evaluate((el) => {
    for (let at: Element | null = el; at; at = at.parentElement) {
      const colour = getComputedStyle(at).backgroundColor;
      if (colour !== 'rgba(0, 0, 0, 0)') return colour;
    }
    return 'none';
  })).toBe(dusk ? 'rgb(33, 30, 39)' : 'rgb(21, 24, 28)');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

// G-15c c2: listening for hifz (repeat, range, speed) fits every screen.
test('listening: repeat an ayah, loop a range, change the speed', async ({ page }) => {
  await page.goto('/dev/quran/read');
  await page.getByRole('button', { name: 'Reading settings' }).click();
  const settings = page.getByRole('dialog', { name: 'Reading settings' });
  await settings.getByLabel('Repeat each ayah', { exact: true }).selectOption('3');
  await settings.getByLabel('Repeat ayat from', { exact: true }).selectOption({ label: '113:1' });
  await expect(settings.getByLabel('Repeat ayat to', { exact: true })).toBeVisible();
  await settings.getByLabel('Repeat ayat to', { exact: true }).selectOption({ label: '113:5' });
  await settings.getByLabel('Speed', { exact: true }).selectOption('1.25');
  for (const field of await settings.locator('select:visible').all()) {
    expect(await field.evaluate((node) => parseFloat(getComputedStyle(node).fontSize))).toBeGreaterThanOrEqual(16);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('N-74, P-32: one row of actions on the ayah sheet, and no button opens with a ring', async ({ page }, testInfo) => {
  await page.goto('/dev/quran/share?ayah=112:1');
  const sheet = page.getByRole('dialog', { name: 'Al-Ikhlas, ayah 1' });
  await expect(sheet).toBeFocused();
  const close = (await sheet.getByRole('button', { name: 'Close' }).boundingBox())!;
  expect(Math.min(close.width, close.height)).toBeGreaterThanOrEqual(44);
  const actions = sheet.getByRole('group', { name: 'With Al-Ikhlas, ayah 1' }).getByRole('button');
  await expect(actions).toHaveText(['Tafsir', 'Save for revision', 'Copy', 'Share']);
  const boxes = await actions.evaluateAll((all) => all.map((el) => el.getBoundingClientRect().toJSON() as DOMRect));
  if (testInfo.project.name === '390') expect(new Set(boxes.map((box) => box.top)).size).toBe(1);
  expect(Math.min(...boxes.map((box) => box.height))).toBeGreaterThanOrEqual(44);
  await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
  expect(await sheet.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
});
