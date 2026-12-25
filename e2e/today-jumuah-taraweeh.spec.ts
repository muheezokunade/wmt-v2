import { expect, test } from '@playwright/test';
import { checkScreen, watch } from './support';

// D-19 (Dec-43): Friday and a Ramadan night on Today, without waiting for the date (sample data, no
// sign-in). /dev/today?date= shows that day; a Ramadan night's clock is after Isha.
test("Today on a Friday: Dhuhr is \"Jumu'ah or Dhuhr\"", async ({ page }, testInfo) => {
  const seen = watch(page);
  await page.goto('/dev/today?date=2027-01-08');
  const dhuhr = page.getByRole('checkbox', { name: /Jumu'ah or Dhuhr/ });
  const fold = page.getByRole('button', { name: /^\d+ done/ });
  await fold.click(); // TODAY-DONE: it's done, so it's in the done row
  await expect(dhuhr).toBeVisible();
  await expect(page.getByRole('checkbox', { name: /^Dhuhr\b/ })).toHaveCount(0);
  await expect(dhuhr).toHaveAttribute('aria-checked', 'true');
  await dhuhr.click();
  await page.getByRole('dialog').getByRole('button', { name: 'Yes, uncheck it' }).click();
  await expect(dhuhr).toHaveAttribute('aria-checked', 'false');
  await dhuhr.click();
  await page.getByRole('dialog').getByRole('button', { name: 'Yes, Alhamdulillah' }).click();
  if ((await fold.getAttribute('aria-expanded')) === 'false') await fold.click();
  await expect(dhuhr).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByRole('checkbox', { name: /Taraweeh/ })).toHaveCount(0);
  await checkScreen(page, testInfo, seen, 'today-friday', 'Today');
});

test('Today on a Ramadan night: Taraweeh is a bonus and leaves the day % unchanged', async ({ page }, testInfo) => {
  const seen = watch(page);
  const taraweeh = page.getByRole('checkbox', { name: /Taraweeh/ });
  await page.goto('/dev/today?date=2027-02-17&at=12:00'); // a Wednesday in Ramadan 1448, before Isha
  await expect(page.getByRole('checkbox', { name: /Isha/ })).toBeVisible();
  await expect(taraweeh).toHaveCount(0);
  await page.goto('/dev/today?date=2027-02-17'); // the preview clock defaults to after Isha on Ramadan nights
  await expect(taraweeh).toBeVisible();
  await expect(taraweeh).toContainText('Bonus');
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
  await page.getByRole('button', { name: /^\d+ done/ }).click(); // TODAY-DONE: done, it's in the done row
  await expect(taraweeh).toHaveAttribute('aria-checked', 'true');
  await expect(count).toHaveText(before ?? '');
  expect(await ringPct()).toBe(pct);
  await checkScreen(page, testInfo, seen, 'today-ramadan-night', 'Today');
});
