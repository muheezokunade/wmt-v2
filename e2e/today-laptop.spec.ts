import { expect, test } from '@playwright/test';

// NEW-TODAY on a laptop (the board Muheez approved, 22 Dec): the day, the buddy and the family on the left; what's done, what's
// next and the list on the right. Under 1,312px there isn't room for two beside the menu, so it keeps the phone's order.
for (const query of ['?at=14:30', '?missed=both&slept&at=14:30', '?new']) {
  test(`Today on a laptop ${query}`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== '1440', 'sets its own widths, once');
    // DAY-ONE (c9-day-one-laptop): before her first day the region is just "Your day", with no closing time.
    const day = page.getByRole('region', { name: /^(Your day|Today)/ }).first();
    const right = page.locator('[data-laptop] > div').first();
    for (const width of [1312, 1440, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`/dev/today${query}`);
      await expect(page.getByRole('heading', { name: 'Today', exact: true })).toBeVisible();
      const [a, b] = [(await day.boundingBox())!, (await right.boundingBox())!];
      expect(Math.round(a.width)).toBe(408);
      expect(Math.round(b.width)).toBe(600);
      expect(b.x - (a.x + a.width)).toBeCloseTo(32, 0);
      expect(b.y).toBeCloseTo(a.y, 0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    }
    await page.setViewportSize({ width: 1280, height: 900 });
    const [a, b] = [(await day.boundingBox())!, (await right.boundingBox())!];
    expect(b.y).toBeGreaterThan(a.y + a.height);
  });
}
