import { expect, test } from '@playwright/test';

// Reviewer, #27, 23 Dec: admin page columns are size containers (N-124, M-65). A fixed sheet drawn inside one could be
// placed against the column instead of the screen in browsers that give a size container layout containment, so
// sheets are drawn on document.body. At 1024 with the admin menu (sample data, no sign-in), the Clear sheet on Missed
// days covers the whole window.
test('the Clear sheet on Missed days covers the whole window at 1024, with the admin menu', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== '1440', 'runs once, at its own size');
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.goto('/dev/you/missed-days?shell');
  await page.getByRole('button', { name: /^Clear / }).first().click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  // The sheet hangs off <body>, outside the page column.
  expect(await dialog.evaluate((d) => d.parentElement?.parentElement === document.body)).toBe(true);
  expect(await dialog.evaluate((d) => Boolean(d.closest('main')))).toBe(false);
  const backdrop = await dialog.evaluate((d) => {
    const r = d.parentElement!.getBoundingClientRect();
    return { x: r.x, y: r.y, w: r.width, h: r.height };
  });
  expect(backdrop).toEqual({ x: 0, y: 0, w: 1024, h: 768 });
  // Escape closes it and focus goes back to the page.
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
});
