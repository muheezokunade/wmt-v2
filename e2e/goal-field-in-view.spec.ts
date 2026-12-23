import { expect, test } from '@playwright/test';

// #27, 23 Dec: on a laptop, a field reached with Tab could sit under New goal's pinned Save bar.
test('New goal: nothing reached with Tab is under the Save bar', async ({ page }) => {
  test.skip(test.info().project.name !== '390', 'sets its own sizes');
  for (const [width, height] of [[390, 844], [1024, 768], [1440, 900]] as const) {
    await page.setViewportSize({ width, height });
    await page.goto('/dev/goals/new');
    await expect(page.locator('[data-save-bar]')).toBeVisible();
    let stops = 0;
    for (let i = 0; i < 60; i++) {
      await page.keyboard.press('Tab');
      const at = await page.evaluate(() => {
        const el = document.activeElement; const bar = document.querySelector('[data-save-bar]')!;
        if (!el || el === document.body || bar.contains(el)) return null;
        return { what: el.getAttribute('aria-label') ?? el.id ?? el.tagName, under: el.getBoundingClientRect().bottom - bar.getBoundingClientRect().top };
      });
      if (!at) { if (stops) break; else continue; }
      stops++;
      expect(at.under, `${at.what} at ${width}`).toBeLessThanOrEqual(0);
    }
    expect(stops).toBeGreaterThan(5);
  }
});
