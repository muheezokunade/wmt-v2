import { expect, test } from '@playwright/test';

/** #830, 24 Dec: the walk at 360 wide. */
test('Membership: the price stays on one line on small phones', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== '390', 'its own widths, once');
  for (const width of [320, 351, 360, 374, 390]) {
    await page.setViewportSize({ width, height: 740 });
    // FEE-WORDS: before paying, the big words are the days; the price as the big words is a paid member's (?paid).
    await page.goto('/dev/you/membership?paid');
    const unit = page.getByText('a month', { exact: true }).first();
    await expect(unit).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    expect(await unit.evaluate((e) => new Set([...e.getClientRects()].filter((r) => r.width > 1).map((r) => Math.round(r.top))).size), `${width}`).toBe(1);
  }
});

test('History: the month table never makes the page scroll sideways', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== '390', 'its own widths, once');
  for (const [width, text] of [[320, 100], [360, 100], [360, 130], [390, 130], [360, 200]] as const) {
    await page.setViewportSize({ width, height: 740 });
    await page.goto('/dev/you/history');
    await page.addStyleTag({ content: `html { font-size: ${text}% !important; }` });
    const table = page.getByRole('table').first();
    await expect(table).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${width} at ${text}%`).toBe(0);
    if (text < 200) expect(await table.evaluate((t) => t.scrollWidth - t.parentElement!.clientWidth), `${width} at ${text}%: all four columns`).toBeLessThanOrEqual(0);
  }
});
