import { expect, test } from '@playwright/test';

// Muheez (6 Dec): Share sends a WMT ayah card. Both sizes, for a short ayah (112:1) and the longest (2:282).
test('ayah share cards render in both sizes for a short and a long ayah', async ({ page }) => {
  await page.goto('/dev/ayah-card');
  await expect(page.locator('figure')).toHaveCount(6, { timeout: 30_000 });
  const size = (id: string) => page.locator(`figure[data-card="${id}"] img`).evaluate((img: HTMLImageElement) => `${img.naturalWidth}x${img.naturalHeight}`);
  await expect.poll(() => size('112:1-feed')).toBe('1080x1350');
  await expect.poll(() => size('112:1-story')).toBe('1080x1920');
  // N-75: the longest ayah can't be read on a post, so it isn't squeezed onto one (the sheet offers it as text).
  await expect(page.locator('figure[data-card="2:282-feed"]').getByRole('status')).toHaveText('2:282 is too long for one card at this size.');
  // A status fills the screen, so it may just fit there, depending on the font.
  const story = page.locator('figure[data-card="2:282-story"]');
  if (await story.locator('img').count()) await expect.poll(() => size('2:282-story')).toBe('1080x1920');
  else await expect(story.getByRole('status')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
