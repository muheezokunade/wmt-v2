import { expect, test } from '@playwright/test';

// #830 (24 Dec): on a slow line /join/2027 showed "Loading…" with the footer under it, then the footer jumped away.
for (const open of [true, false]) {
  test(`the Join page's footer doesn't jump while sign-ups are being asked about (${open ? 'open' : 'closed'})`, async ({ page }) => {
    let answer = () => {};
    const asked = new Promise<void>((done) => { answer = done; });
    await page.route('**/rest/v1/rpc/season_open', async (route) => { await asked; await route.fulfill({ json: open }); });
    // No event: its line comes with an answer of its own, only while sign-ups are closed.
    await page.route(/upcoming_events|public_events/, (route) => route.fulfill({ json: [] }));
    await page.addInitScript(() => {
      const w = window as unknown as { moved: number };
      w.moved = 0;
      new PerformanceObserver((list) => {
        for (const e of list.getEntries() as Array<PerformanceEntry & { value: number }>) w.moved += e.value;
      }).observe({ type: 'layout-shift', buffered: true });
    });
    await page.goto('/join/2027');
    await expect(page.getByText('Loading…')).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(400);
    await page.evaluate(() => { (window as unknown as { moved: number }).moved = 0; });
    answer();
    await expect(page.getByText('Loading…')).toHaveCount(0);
    await page.waitForTimeout(500);
    expect(await page.evaluate(() => (window as unknown as { moved: number }).moved)).toBeLessThan(0.01);
  });
}
