import { expect, test } from '@playwright/test';

// ONE-COLUMN (Muheez's choice): on a tablet and a laptop Today is the phone's one column, as before #789: the day, the buddy,
// then the list, one under the other, never wider than the page's column, and nothing goes sideways.
for (const query of ['?at=14:30', '?missed=both&slept&at=14:30', '?new']) {
  test(`Today on a laptop ${query}`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== '1440', 'sets its own widths, once');
    const day = page.getByRole('region', { name: /^(Your day|Today)/ }).first();
    const buddy = page.getByRole('region', { name: /^Your buddy/ });
    for (const width of [820, 1024, 1312, 1440, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`/dev/today${query}`);
      await expect(page.getByRole('heading', { name: 'Today', exact: true })).toBeVisible();
      const [a, b] = [(await day.boundingBox())!, (await buddy.boundingBox())!];
      expect(b.y, `${width}: the buddy under the day`).toBeGreaterThanOrEqual(a.y + a.height - 1);
      expect(a.width, `${width}: one column`).toBeLessThanOrEqual(640);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    }
  });
}
