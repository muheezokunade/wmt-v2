import { expect, test } from '@playwright/test';

// What was left of the UX audit (#27, 23 Dec): the parts only a browser can show.
const LOOKS = ['plain', 'dawn', 'dusk'] as const;

for (const look of LOOKS) {
  test.describe(look, () => {
    test.beforeEach(async ({ page }) => {
      await page.addInitScript((value) => localStorage.setItem('wmt.look', value), look);
    });

    test(`N-59: on a small phone the icons stay beside the title (${look})`, async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 700 });
      await page.goto('/dev/community');
      const title = await page.getByRole('heading', { level: 1, name: 'Community' }).boundingBox();
      const bell = await page.getByRole('link', { name: /Notifications/ }).first().boundingBox();
      expect(bell!.y).toBeLessThan(title!.y + title!.height);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    });

    test(`P-27: "Record voice note" stays on one line on a small phone (${look})`, async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 700 });
      await page.goto('/dev/today?due&slept');
      const lines = await page.getByRole('link', { name: 'Record voice note' }).evaluate((x) => {
        const range = document.createRange();
        range.selectNodeContents(x);
        return new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size;
      });
      expect(lines).toBe(1);
    });

    test(`N-110: families sit side by side when there is room, and one under another on a phone (${look})`, async ({ page }) => {
      const tops = () => page.getByRole('region', { name: /family$/i }).evaluateAll((all) => all.map((x) => Math.round(x.getBoundingClientRect().top)));
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto('/dev/family/admin?shell&three');
      await expect(page.getByRole('region', { name: /family$/i })).toHaveCount(3);
      expect(new Set(await tops()).size).toBe(1);
      // A family's sheets are inside its card, so nothing around the cards may hold a fixed box (a container query can, in some browsers).
      expect(await page.getByRole('region', { name: /family$/i }).first().evaluate((card) => {
        const holds: string[] = [];
        for (let el = card.parentElement; el && !el.matches('main, [data-wmt-app-main], body'); el = el.parentElement) {
          const css = getComputedStyle(el);
          if (css.containerType !== 'normal' || css.transform !== 'none' || css.filter !== 'none') holds.push(el.className);
        }
        return holds;
      })).toEqual([]);
      await page.setViewportSize({ width: 390, height: 844 });
      await expect.poll(async () => new Set(await tops()).size).toBe(3);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    });
  });
}
