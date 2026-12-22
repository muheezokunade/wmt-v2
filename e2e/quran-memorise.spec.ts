import { expect, test } from '@playwright/test';

test('practises one ayah or word at a time from the revision bank and circle', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });

  await page.goto('/dev/quran/revision', { waitUntil: 'domcontentloaded' });
  await page.getByRole('link', { name: /Ayah 1:2/ }).click();
  const ayah = page.getByRole('listitem', { name: 'Al-Fatihah, ayah 2' });
  await expect(ayah.locator('[lang="ar"]')).toHaveCount(0);
  await ayah.getByRole('button', { name: 'Reveal Al-Fatihah, ayah 2' }).click();
  await expect(ayah.locator('[lang="ar"]')).toBeVisible();
  await page.getByRole('tab', { name: 'By word' }).click();
  await ayah.getByRole('button', { name: 'Reveal word 1 of Al-Fatihah, ayah 2' }).click();
  await expect(ayah.locator('[lang="ar"]')).toHaveCount(1);
  await page.getByRole('button', { name: 'Hide all' }).click();
  await expect(ayah.locator('[lang="ar"]')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

  await page.goto('/dev/quran', { waitUntil: 'domcontentloaded' });
  await page.getByRole('region', { name: 'Your circle portions' }).getByRole('link', { name: /Al-Fatihah 2–3/ }).click();
  await expect(page.getByRole('listitem', { name: 'Al-Fatihah, ayah 2' })).toBeVisible();
  await expect(page.getByRole('listitem', { name: 'Al-Fatihah, ayah 3' })).toBeVisible();
  await expect(page.getByRole('listitem', { name: 'Al-Fatihah, ayah 4' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Next page' })).toBeDisabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(errors).toEqual([]);
});
