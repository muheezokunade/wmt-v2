import { expect, test } from '@playwright/test';

// SIDEWAYS (Reviewer, 24 Dec): a phone on its side. Today shows the first action without scrolling, and the tick sheet's two
// buttons are in reach even with large text. Upright is unchanged (the other Today tests).
for (const [width, height] of [[640, 360], [844, 390]] as const) {
  test(`SIDEWAYS: Today at ${width} by ${height}, the first action in view and the tick sheet in reach at 200% text`, async ({ page }) => {
    test.skip(test.info().project.name !== '390', 'sets its own sizes');
    await page.setViewportSize({ width, height });
    await page.goto('/dev/today');
    const first = page.getByRole('checkbox').first();
    await expect(first).toBeInViewport();
    await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
    await page.getByRole('checkbox').filter({ hasNot: page.locator('[aria-checked=true]') }).first().click();
    const sheet = page.getByRole('dialog');
    await expect(sheet.getByRole('button', { name: 'Yes, Alhamdulillah' })).toBeInViewport({ ratio: 1 });
    await expect(sheet.getByRole('button', { name: 'Not yet' })).toBeInViewport({ ratio: 1 });
    expect((await sheet.boundingBox())!.y).toBeGreaterThanOrEqual(0);
  });
}
