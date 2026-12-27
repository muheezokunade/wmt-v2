import { expect, test, type Page } from '@playwright/test';
import { answerPrayerTimes } from './prayerTimes';

// The app's service worker would fetch the prayer times itself, past the test's answer (page.route doesn't see its
// requests): WebKit showed the real times now and then. These tests answer them, so it's kept out.
test.use({ serviceWorkers: 'block' });

/**
 * TICK-STILL (Reviewer, #830 27 Dec 11:13 and 12:30): a tick that hasn't reached the server by about 5 seconds used to come
 * back into the list with "Waiting to send" under it, and a line came above the list. Every action below jumped down (149 px
 * at 390) at a moment no thumb could see coming, so a quick tap meant for the next action landed on another one, or on
 * nothing (second-tap.iphone.spec.ts:63, now and then in WebKit). Now nothing moves: the done row says "· 1 sending" in its
 * own line, at the same height. The sample page never reaches a server, so every tick waits here.
 */
const tickAndWait = async (page: Page) => {
  await page.getByRole('checkbox', { checked: false }).first().click();
  await page.getByRole('button', { name: 'Yes, Alhamdulillah' }).click();
  await expect(page.getByRole('button', { name: 'Yes, Alhamdulillah' })).toHaveCount(0);
  const next = page.getByRole('checkbox', { checked: false }).first();
  const row = page.getByRole('checkbox', { name: (await next.getAttribute('aria-label'))!, exact: true });
  const doneRow = page.getByRole('button', { name: /^\d+ done/ });
  await page.waitForTimeout(600);   // the page has come to rest after the tick (DONE-CLOSES)
  const before = { next: (await row.boundingBox())!.y, done: (await doneRow.boundingBox())!.height };
  await expect(page.getByText(/reached us yet\. Keep WMT open until they do\./)).toBeVisible({ timeout: 10_000 });
  await page.waitForTimeout(300);
  return { before, after: { next: (await row.boundingBox())!.y, done: (await doneRow.boundingBox())!.height }, doneRow };
};

test('a tick still waiting after 5 seconds moves no action on Today', async ({ page }) => {
  await answerPrayerTimes(page, 0);   // PRAYER-STILL: not from an outside service
  await page.goto('/dev/today?moved&at=12:00');
  const { before, after, doneRow } = await tickAndWait(page);
  expect(Math.abs(after.next - before.next), 'the next action stayed where it was').toBeLessThan(1);
  expect(after.done, 'the done row kept its height').toBe(before.done);
  await expect(doneRow).toContainText(/\d+ done · 1 sending/);
  await expect(doneRow).toHaveAccessibleName(/^\d+ done, 1 still sending/);
  await expect(page.getByText('Waiting to send')).toHaveCount(0);
});

test('at 360 px with text at 200%, the done row keeps its height too', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await answerPrayerTimes(page, 0);
  await page.goto('/dev/today?moved&at=12:00');
  await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
  const { before, after } = await tickAndWait(page);
  expect(after.done, 'the done row kept its height').toBe(before.done);
  expect(Math.abs(after.next - before.next), 'the next action stayed where it was').toBeLessThan(1);
});
