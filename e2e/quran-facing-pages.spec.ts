import { expect, test } from '@playwright/test';

test('faces pages right to left on desktop and tablet landscape', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  const width = page.viewportSize()!.width;

  await page.goto('/dev/quran/read', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('region', { name: 'Mushaf page 604' })).toBeVisible();
  await page.getByRole('button', { name: 'Next page' }).click();
  const first = page.getByRole('region', { name: 'Mushaf page 1' });
  const second = page.getByRole('region', { name: 'Mushaf page 2' });
  await expect(first).toBeVisible();

  if (width < 1024) await expect(second).toHaveCount(0);
  if (width === 820) {
    await page.setViewportSize({ width: 1024, height: 1366 });
    await expect(second).toHaveCount(0);
    await page.setViewportSize({ width, height: 600 });
  }
  if (width >= 820) {
    await expect(second).toBeVisible();
    expect((await first.boundingBox())!.x).toBeGreaterThan((await second.boundingBox())!.x);
    await expect(page.getByRole('button', { name: 'Done reading · log 3 pages' })).toBeEnabled();
    await second.locator('[data-ayah-end][data-key="2:2"]').first().click(); // G-15c c1: the ayah number opens the sheet
    const sheet = page.getByRole('dialog', { name: 'Al-Baqarah, ayah 2' });
    await expect(sheet).toBeVisible();
    await sheet.getByRole('button', { name: 'Close' }).click();
    await page.getByRole('button', { name: 'Previous page' }).click();
    await expect(page.getByRole('region', { name: 'Mushaf page 604' })).toBeVisible();
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(errors).toEqual([]);
});
