import { expect, test, type Page } from '@playwright/test';

// ACCESS-3 (#27, 23 Dec): what the long look checks found on tomorrow's version. Sample data, in Dawn and Dusk.
async function show(page: Page, look: string, path: string) {
  await page.addInitScript((choice) => window.localStorage.setItem('wmt.look', choice), look);
  await page.goto(path);
  await expect(page.locator('h1').first()).toBeVisible();
  test.skip((await page.locator('html').getAttribute('data-look')) !== look, 'this build has Looks off (VITE_LOOKS)');
}

for (const look of ['dawn', 'dusk']) {
  test(`Notifications at 200% text in ${look}: every word shows, and nothing lies on anything`, async ({ page }) => {
    test.skip(test.info().project.name !== '390', 'sets its own widths');
    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      await show(page, look, '/dev/today/notifications');
      await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
      const title = await page.getByRole('heading', { level: 1 }).evaluate((h) => { const r = document.createRange(); r.selectNodeContents(h); const b = r.getBoundingClientRect(); return { right: b.right, bottom: b.bottom }; });
      const all = (await page.getByRole('button', { name: 'Mark all read' }).boundingBox())!;
      expect(all.x >= title.right || all.y >= title.bottom - 8, `${width}: Mark all read is clear of the title`).toBe(true);
      const cut = await page.getByRole('listitem').locator('span').evaluateAll((spans) =>
        spans.filter((x) => getComputedStyle(x).overflow === 'hidden' && (x.scrollHeight > x.clientHeight + 2 || x.scrollWidth > x.clientWidth + 2)).map((x) => x.textContent));
      expect(cut, `${width}: cut off`).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${width}: sideways`).toBeLessThanOrEqual(0);
    }
  });

  test(`You in ${look}: the keyboard's ring shows inside a card with one row`, async ({ page }) => {
    await show(page, look, '/dev/you');
    for (const row of [page.getByRole('link', { name: /Your buddy/ }), page.getByRole('link', { name: /Admin tools/ })]) {
      await row.focus();
      await page.keyboard.press('Shift+Tab');
      await page.keyboard.press('Tab');
      await expect(row).toBeFocused();
      await expect(row).toHaveCSS('outline-style', 'solid');
      await expect(row).toHaveCSS('outline-offset', '-3px'); // the card cuts off anything outside it
    }
  });
}
