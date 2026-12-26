import { expect, test, type Page } from '@playwright/test';

// Today's size (#27, Reviewer 23 Dec): the parts that load late must never take a page down. Each file is refused
// once, then twice; the page stays, says what it says with no line, and the part comes when the file does.
const refuse = async (page: Page, file: RegExp, times: number) => {
  let left = times;
  await page.route(file, (route) => (left-- > 0 ? route.abort('internetdisconnected') : route.continue()));
};
const noErrorPage = async (page: Page) => {
  await expect(page.getByText('Something went wrong')).toHaveCount(0);
  await expect(page.getByText(/Unexpected Application Error/)).toHaveCount(0);
};

for (const times of [1, 2]) {
  test(`Today: the tick sheet's file refused ${times === 1 ? 'once' : 'twice'}, Today stays and a tick still saves`, async ({ page }) => {
    // Before Today's own files are asked for, so the early fetch is refused too. (What a tap says when the file never
    // comes is in quietLazy.test.tsx: the sample page also has the sheet in its own file.)
    await refuse(page, /\/assets\/TickSheet-[\w-]+\.js$/, times);
    await page.goto('/dev/today?at=12:00');
    const action = page.getByRole('checkbox', { name: /Walk 6,000 steps/ });
    await action.click();
    const sheet = page.getByRole('dialog', { name: 'Are you sure?' });
    await expect(sheet).toBeVisible();
    await sheet.getByRole('button', { name: 'Yes, Alhamdulillah' }).click();
    // TODAY-DONE: done, it folds into the done row; Show finds it there, ticked.
    await page.getByRole('button', { name: /^\d+ done/ }).click();
    await expect(action).toHaveAttribute('aria-checked', 'true');
    await noErrorPage(page);
    await expect(page.getByRole('heading', { name: 'Today', exact: true })).toBeVisible();
  });

  test(`Today: "Your week" and "I slept off" refused ${times === 1 ? 'once' : 'twice'}, Today stays`, async ({ page }) => {
    await refuse(page, /\/assets\/(TodayMore|SleptOffButton)-[\w-]+\.js$/, times * 2);
    await page.goto('/dev/today?at=12:00');
    await expect(page.getByRole('heading', { name: 'Today', exact: true })).toBeVisible();
    await expect(page.getByRole('checkbox', { name: /Walk 6,000 steps/ })).toBeVisible();
    await page.waitForTimeout(1500);
    await noErrorPage(page);
  });
}

test('A first visit: the gate\'s screen refused, then everything refused, it never shows the error page', async ({ page, context }) => {
  await refuse(page, /\/assets\/Gate-[\w-]+\.js$/, 1000);
  await page.goto('/today');
  // Signed out, so the gate sends her to sign in, from a file it can't fetch: it says it's reconnecting instead.
  await expect(page.getByRole('heading', { name: 'Reconnecting…' })).toBeVisible();
  await noErrorPage(page);
  await context.setOffline(true);
  await page.waitForTimeout(1000);
  await noErrorPage(page);
  await context.setOffline(false);
  await page.unroute(/\/assets\/Gate-[\w-]+\.js$/);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  // The file comes: on to sign in, as usual.
  await expect(page).toHaveURL(/\/signin/, { timeout: 15_000 });
  await noErrorPage(page);
});
