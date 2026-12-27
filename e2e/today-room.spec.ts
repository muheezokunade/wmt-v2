import { expect, test, type Page } from '@playwright/test';

// TODAY-ROOM (Reviewer, #830 27 Dec 10:04): the parts of Today that now come after the first download never move the list.
// Their files are held back until the page has settled, then let through; the first row must not move. The place card is
// in the first download again, and "Watch how" has a stand-in of its own size until its file comes. 390, no service worker.
test.use({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });

async function holdLateParts(page: Page) {
  let release!: () => void;
  const released = new Promise<void>((resolve) => { release = resolve; });
  await page.route(/\/assets\/(HowTo|ExcusedDays)-[\w-]+\.js$/, async (route) => { await released; await route.continue(); });
  return release;
}

for (const [what, query] of [
  ['the Welcome box and its "Watch how"', '?new&nocity&at=12:00'],
  ['a fee due', '?at=12:00&fee'],
  ['the place card', '?at=12:00&moved'],
  ['a sister with excused days', '?at=12:00&excused'],
] as const) {
  test(`Today with ${what}: the first row stays where it was when the late parts come`, async ({ page }) => {
    const release = await holdLateParts(page);
    await page.goto(`/dev/today${query}`);
    // The first row; on a day with nothing to tick yet (the Welcome box), what comes after "Watch how".
    const row = query.includes('new') ? page.getByRole('button', { name: /^Tomorrow ·/ }) : page.locator('section [role=checkbox]').first();
    await expect(row).toBeVisible();
    // Let everything else on the page settle first (prayer times, the hero), with the late parts still held.
    await page.waitForTimeout(3000);
    const before = (await row.boundingBox())!.y;
    if (query.includes('moved')) await expect(page.getByRole('region', { name: 'Actions with no time yet' })).toBeVisible();
    release();
    await page.waitForTimeout(1500);
    expect(Math.abs((await row.boundingBox())!.y - before), 'the first row moved when the late parts came').toBeLessThan(1);
    if (query.includes('new')) await expect(page.getByRole('button', { name: /Watch how/ })).toBeVisible();
  });
}
