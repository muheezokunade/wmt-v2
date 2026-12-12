import { expect, test } from '@playwright/test';
import { checkScreen, watch } from './support';

// D-19 (Dec-43): Friday and a Ramadan night on Today, without waiting for the date (sample data, no
// sign-in). /dev/today?date= shows that day; a Ramadan night's clock is after Isha.
test("Today on a Friday: Dhuhr is \"Jumu'ah or Dhuhr\"", async ({ page }, testInfo) => {
  const seen = watch(page);
  await page.goto('/dev/today?date=2027-01-08');
  await expect(page.getByRole('checkbox', { name: /Jumu'ah or Dhuhr/ })).toBeVisible();
  await expect(page.getByRole('checkbox', { name: /Taraweeh/ })).toHaveCount(0);
  await checkScreen(page, testInfo, seen, 'today-friday', 'Today');
});

test('Today on a Ramadan night: Taraweeh is a bonus and leaves the day % unchanged', async ({ page }, testInfo) => {
  const seen = watch(page);
  await page.goto('/dev/today?date=2027-02-17');   // a Wednesday in Ramadan 1448
  const taraweeh = page.getByRole('checkbox', { name: /Taraweeh/ });
  await expect(taraweeh).toBeVisible();
  await expect(taraweeh).toContainText('BONUS');
  await expect(page.getByText("Taraweeh is a Ramadan bonus. It doesn't count toward your day.")).toBeVisible();
  await expect(page.getByRole('checkbox', { name: /Jumu'ah/ })).toHaveCount(0);
  const count = page.getByText(/\d+ of \d+ done/).first();
  const before = await count.textContent();
  // The ring's %, not its whole text: the arc's prayer times can arrive between the two reads.
  const ringPct = async () => (await page.locator('section[aria-label^="Your day"]').innerText()).match(/\d+%/)?.[0];
  const pct = await ringPct();
  expect(pct).toMatch(/^\d+%$/);
  await taraweeh.click();
  await page.getByRole('dialog').getByRole('button', { name: 'Yes, Alhamdulillah' }).click();
  await expect(taraweeh).toHaveAttribute('aria-checked', 'true');
  await expect(count).toHaveText(before ?? '');
  expect(await ringPct()).toBe(pct);
  await checkScreen(page, testInfo, seen, 'today-ramadan-night', 'Today');
});
