import { expect, test } from '@playwright/test';

// PRAYER-NOTE (Reviewer, #830 27 Dec): prayer times can fail seconds after Today's list shows. The note that says so
// must not push the list down, or a tap meant for one action lands on another. Dawn, Dusk and Plain, at 390.
test.use({ serviceWorkers: 'block' });

for (const look of ['dawn', 'dusk', 'plain'] as const) {
  test(`the prayer-times note doesn’t move the list (${look})`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== '390', 'the list sits under the hero only on a phone');
    let fail: (() => void) | null = null;
    const held = new Promise<void>((resolve) => { fail = resolve; });
    await page.route(/api\.aladhan\.com/, async (route) => { await held; await route.abort(); });
    await page.addInitScript((l) => localStorage.setItem('wmt.look', l), look);
    await page.goto('/dev/today?at=12:00');
    const row = page.locator('section [role=checkbox]').first();
    await expect(row).toBeVisible();
    await page.waitForTimeout(1500);
    const before = (await row.boundingBox())?.y;
    fail!();
    await expect(page.getByText("Prayer times couldn't load", { exact: false })).toBeVisible({ timeout: 15_000 });
    const after = (await row.boundingBox())?.y;
    expect(before).toBeDefined();
    expect(Math.abs((after ?? 0) - (before ?? 0)), 'the list moved when the note came').toBeLessThan(1);
  });
}
