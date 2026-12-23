import { expect, test } from '@playwright/test';

// In the admin frame a text box stops at 420px on a laptop (AppShell, N-131). A box with a button beside it must keep the
// button next to it, not at the far side of the page (Claude 7, 23 Dec). The sample pages have no frame, so its rule is added here.
for (const [name, path, button] of [['Families', '/dev/family/admin', 'Create'], ['Free days', '/dev/you/free-days', 'Add']] as const) {
  test(`${name}: the button sits next to its box`, async ({ page }) => {
    await page.goto(path);
    const add = page.getByRole('button', { name: button, exact: true }).first();
    await expect(add).toBeVisible();
    await page.addStyleTag({ content: `@media (min-width: 1024px) { [data-wmt-app-main] { max-width: 1080px !important; } [data-wmt-app-main] :where(input) { max-width: 420px; } }` });
    const box = (await add.locator('xpath=preceding-sibling::input').boundingBox())!;
    const next = (await add.boundingBox())!;
    expect(Math.round(next.x - box.x - box.width)).toBe(10);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
}
