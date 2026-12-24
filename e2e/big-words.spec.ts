import { expect, test, type Page } from '@playwright/test';

// #830 (24 Dec): text at 200%, in Dawn and Dusk. Words ran into each other, broke in two, left their card or were cut off.
const at200 = async (page: Page, url: string, look: string) => {
  await page.addInitScript((l) => window.localStorage.setItem('wmt.look', l), look);
  await page.goto(url);
  await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
  await page.waitForTimeout(400);
};
/** Where the words themselves are, not their boxes. */
const words = (page: Page, within: string) => page.locator(within).evaluateAll((all) => all.map((e) => {
  const range = document.createRange();
  range.selectNodeContents(e);
  const r = range.getBoundingClientRect();
  return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, text: e.textContent ?? '' };
}));
const meeting = (all: Awaited<ReturnType<typeof words>>) => all.flatMap((a, i) => all.slice(i + 1)
  .filter((b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1)
  .map((b) => `${a.text} / ${b.text}`));

for (const look of ['dawn', 'dusk']) {
  test(`200% text in ${look}: a post's buttons keep apart`, async ({ page }) => {
    await at200(page, '/dev/community', look);
    await expect(page.getByRole('button', { name: /^Maa shaa Allaah/ }).first()).toBeVisible();
    expect(meeting(await words(page, '[class*="_actionsBox_"] [class*="_action_"]'))).toEqual([]);
  });

  test(`200% text in ${look}: the Mushaf's tools keep apart`, async ({ page }) => {
    await at200(page, '/dev/quran/read', look);
    await expect(page.locator('[class*="_tool_"]').first()).toBeVisible();
    expect(meeting(await words(page, '[class*="_tool_"]'))).toEqual([]);
  });

  test(`200% text in ${look}: Grow's seven days are whole and inside their card`, async ({ page }) => {
    await at200(page, '/dev/quran', look);
    const days = page.locator('[class*="_dots_"] > li');
    await expect(days).toHaveCount(7);
    const card = (await page.locator('[class*="_week_"]').boundingBox())!;
    for (const day of await words(page, '[class*="_dots_"] > li')) expect(day.right, day.text).toBeLessThanOrEqual(card.x + card.width);
    // One line each.
    for (const height of await page.locator('[class*="_dots_"] > li > span:last-child').evaluateAll((all) => all.map((e) => e.getBoundingClientRect().height / parseFloat(getComputedStyle(e).fontSize)))) expect(height).toBeLessThan(2);
  });

  test(`200% text in ${look}: the family message box and the Admin count fit their words`, async ({ page }) => {
    await at200(page, '/dev/family', look);
    const box = page.getByRole('textbox', { name: 'Message to your family' });
    expect(await box.evaluate((e) => { const c = getComputedStyle(e); return e.clientHeight - parseFloat(c.paddingTop) - parseFloat(c.paddingBottom) - parseFloat(c.lineHeight); })).toBeGreaterThanOrEqual(0);
    await page.goto('/dev/you');
    await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
    const count = page.getByRole('link', { name: /Admin tools/ }).locator('[class*="_count_"]');
    expect(await count.evaluate((e) => e.getBoundingClientRect().height - parseFloat(getComputedStyle(e).fontSize))).toBeGreaterThan(4);
  });
}
