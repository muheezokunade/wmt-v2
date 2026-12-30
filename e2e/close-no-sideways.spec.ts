import { expect, test } from './helpers/test';

// Live bug (6 Dec, Muheez's iPhone): Close your day scrolled sideways with a voice-note entry.
// Long real-world content (a pasted link, a long action, a long name), in both modes and after closing.
const fits = (page: import('@playwright/test').Page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

test('Close your day never scrolls sideways, with a voice-note entry and long content', async ({ page }) => {
  // The preview's Close my day sends save_journal_entry to staging, and closing then refetches
  // the past entries. Answer here instead: a slow staging left the button on "Closing…" past the
  // 15 s wait (#220, 12 Dec), and this test is about the layout, not the network.
  await page.route('**/rest/v1/**', (route) =>
    /\/rpc\/save_journal_entry/.test(route.request().url())
      ? route.fulfill({ status: 200, contentType: 'application/json', body: '4' })
      : route.abort(),
  );
  // Past entries are this month's: on the 1st the sample ones, from the days before, belong to last month.
  await page.clock.setSystemTime(new Date('2027-01-14T10:00:00Z'));
  await page.goto('/dev/today/close?long');
  await page.getByText('Past entries', { exact: true }).click(); // finding 30: behind a row
  await expect(page.getByRole('heading', { name: 'Your past entries' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Play your voice note/ }).first()).toBeVisible();
  expect(await fits(page)).toBe(true);
  await page.getByRole('radio', { name: 'Good', exact: true }).click(); // M-12: an empty form can't be closed
  await page.getByRole('radio', { name: 'Record 60 seconds' }).click();
  expect(await fits(page)).toBe(true);
  await page.getByRole('button', { name: 'Close my day' }).click();
  await expect(page.getByText('Jazaakumullahu khayran for showing up today.')).toBeVisible();
  expect(await fits(page)).toBe(true);
});

// #830: on a small phone the page stayed scrolled to where the button was, with the thank-you off the top and focus lost.
for (const look of ['plain', 'dawn', 'dusk']) {
  test(`after Close my day the thank-you is on the screen and has focus, in ${look}`, async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 640 });
    await page.addInitScript((l) => { localStorage.setItem('wmt.look', l); }, look);
    await page.route('**/rest/v1/**', (route) => (/\/rpc\/save_journal_entry/.test(route.request().url())
      ? route.fulfill({ status: 200, contentType: 'application/json', body: '4' }) : route.abort()));
    await page.goto('/dev/today/close?long');
    await page.getByRole('radio', { name: 'Good', exact: true }).click();
    const button = page.getByRole('button', { name: 'Close my day' });
    await page.getByText('Past entries', { exact: true }).scrollIntoViewIfNeeded();
    await button.click();
    const thanks = page.getByRole('heading', { name: 'Jazaakumullahu khayran for showing up today.' });
    await expect(thanks).toBeFocused();
    await expect(thanks).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => scrollY)).toBe(0);
  });
}
