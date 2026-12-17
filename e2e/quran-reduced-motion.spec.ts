import { expect, test, type Page } from '@playwright/test';

// Under Reduce motion base.css gives every element a 0.01ms transition. MushafLines measures the
// page at full size before it scales the type, and a transition handed it the old size, so the
// lines stayed too wide for a phone.
test.use({ contextOptions: { reducedMotion: 'reduce' } });

const widestLineOverflow = (page: Page) => page.evaluate(() => Math.max(
  document.documentElement.scrollWidth - innerWidth,
  ...[...document.querySelectorAll<HTMLElement>('[data-line]')].map((line) => line.scrollWidth - line.clientWidth)));

test('Mushaf lines fit the page with Reduce motion on, and again after each width change', async ({ page }) => {
  const { width, height } = page.viewportSize()!;
  await page.goto('/dev/quran/read', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('region', { name: 'Mushaf page 604' })).toBeVisible();
  expect(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches)).toBe(true);
  await page.evaluate(() => document.fonts.ready);
  await expect.poll(() => widestLineOverflow(page)).toBeLessThanOrEqual(1);

  // Every refit starts from type that is already scaled, which is where the old size leaked in.
  for (const next of [width - 15, width, width - 30, width]) {
    await page.setViewportSize({ width: next, height });
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    await expect.poll(() => widestLineOverflow(page), { message: `lines fit at ${next}px` }).toBeLessThanOrEqual(1);
  }
});
