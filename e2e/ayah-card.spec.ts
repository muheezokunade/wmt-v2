import { expect, test } from '@playwright/test';

// Muheez (6 Dec): Share sends a WMT ayah card. Both sizes, for a short ayah (112:1) and the longest (2:282).
test('ayah share cards render in both sizes for a short and a long ayah', async ({ page }) => {
  await page.goto('/dev/ayah-card');
  await expect(page.locator('figure')).toHaveCount(4, { timeout: 30_000 });
  const size = (id: string) => page.locator(`figure[data-card="${id}"] img`).evaluate((img: HTMLImageElement) => `${img.naturalWidth}x${img.naturalHeight}`);
  await expect.poll(() => size('112:1-feed')).toBe('1080x1350');
  await expect.poll(() => size('112:1-story')).toBe('1080x1920');
  // The longest ayah is drawn on the tall card; on the feed card it may say it's too long (the sheet then offers the link).
  await expect.poll(() => size('2:282-story')).toBe('1080x1920');
  const feed = page.locator('figure[data-card="2:282-feed"]');
  if (await feed.locator('img').count()) await expect.poll(() => size('2:282-feed')).toBe('1080x1350');
  else await expect(feed.getByRole('status')).toHaveText('2:282 is too long for one card at this size.');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
