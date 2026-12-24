import { expect, test } from '@playwright/test';

// #830 (24 Dec): on small phones, and with larger text, one button of a row dropped onto a second row by itself.
const ROWS = [
  { at: '/dev/community', row: '[aria-label="Start a post"] div:has(> button:nth-child(4))', each: 'the four kinds to write' },
  { at: '/dev/community', row: '[role="group"][aria-label="Kind of post"]', each: 'the filters' },
  { at: '/dev/community', row: 'article div:has(> button:nth-child(4))', each: "a post's buttons" },
  { at: '/dev/today/close', row: '[role="radiogroup"][aria-labelledby="mood-h"]', each: 'how today was' },
];

for (const { at, row, each } of ROWS) {
  test(`${each}: no button alone on a second row`, async ({ page }) => {
    await page.goto(at);
    await expect(page.locator(row).first()).toBeVisible();
    for (const [width, text] of [[320, 100], [351, 100], [360, 100], [390, 100], [360, 115], [360, 130], [390, 130], [360, 200]] as const) {
      await page.setViewportSize({ width, height: 844 });
      await page.evaluate((size) => { document.documentElement.style.fontSize = `${size}%`; }, text);
      const rows = await page.locator(row).evaluateAll((all) => all.map((one) => {
        const tops = [...one.children].map((c) => Math.round(c.getBoundingClientRect().top));
        return [...new Set(tops)].map((top) => tops.filter((t) => t === top).length);
      }));
      for (const counts of rows) expect(counts, `${width} wide, text at ${text}%`).not.toContain(1);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), `${width}, ${text}%`).toBeLessThanOrEqual(0);
    }
  });
}
