import { expect, test } from '@playwright/test';

// #27, 23 Dec: with 8 moved actions, Set times opened with its Save and Cancel about 1,000px below the screen.
test('Set times: Save and Cancel are on the screen as it opens, and every action can be reached', async ({ page }) => {
  test.skip(test.info().project.name !== '390', 'sets its own sizes');
  for (const [width, height] of [[390, 844], [360, 640], [1440, 900]] as const) {
    await page.setViewportSize({ width, height });
    await page.goto('/dev/today?moved');
    await page.getByRole('button', { name: 'Set times' }).click();
    const sheet = page.getByRole('dialog', { name: 'When do you do these?' });
    for (const name of ['Save', 'Cancel']) await expect(sheet.getByRole('button', { name }), `${name} at ${width}x${height}`).toBeInViewport({ ratio: 1 });
    // The last action's last choice scrolls clear of the buttons.
    const last = sheet.getByRole('radiogroup').last().getByRole('radio').last();
    await last.scrollIntoViewIfNeeded();
    await last.click();
    await expect(last).toHaveAttribute('aria-checked', 'true');
    expect((await last.boundingBox())!.y + (await last.boundingBox())!.height).toBeLessThanOrEqual((await sheet.getByRole('button', { name: 'Save' }).boundingBox())!.y);
  }
});
