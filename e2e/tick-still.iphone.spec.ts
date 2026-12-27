import { expect, test } from '@playwright/test';

/**
 * TICK-STILL (Reviewer, #830 27 Dec 11:13): a tick that hasn't reached the server by about 5 seconds used to come back into
 * the list with "Waiting to send" under it, and a line came above the list. Every action below jumped down (149 px at 390)
 * at a moment no thumb could see coming, so a quick tap meant for the next action landed on another one, or on nothing
 * (second-tap.iphone.spec.ts:63, now and then in WebKit). The sample page never reaches a server, so every tick waits here.
 */
test('a tick still waiting after 5 seconds moves no action on Today', async ({ page }) => {
  await page.goto('/dev/today?moved&at=12:00');
  await page.getByRole('checkbox', { checked: false }).first().click();
  await page.getByRole('button', { name: 'Yes, Alhamdulillah' }).click();
  await expect(page.getByRole('button', { name: 'Yes, Alhamdulillah' })).toHaveCount(0);
  const next = page.getByRole('checkbox', { checked: false }).first();
  const name = (await next.getAttribute('aria-label'))!;
  const row = page.getByRole('checkbox', { name, exact: true });
  await page.waitForTimeout(600);   // the page has come to rest after the tick (DONE-CLOSES)
  const before = (await row.boundingBox())!.y;
  await expect(page.getByText(/reached us yet\. Keep WMT open until they do\./)).toBeVisible({ timeout: 10_000 });
  await page.waitForTimeout(300);
  expect(Math.abs((await row.boundingBox())!.y - before), 'the next action stayed where it was').toBeLessThan(1);
  await expect(page.getByText('Waiting to send')).toHaveCount(0);
});
