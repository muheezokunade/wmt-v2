import { expect, test } from '@playwright/test';
import { checkScreen, watch } from './support';

// FIRST-NIGHT (#27, 22 Dec): someone who joins on launch night has no actions that day, so there's no result to wait
// for. At 8:30pm, 10:59pm, 11:20pm (after the 11pm lock) and 12:30am, Today welcomes them and shows tomorrow's plan,
// never "Locked" or "Your result comes in a few minutes". An existing member with no actions that day gets tomorrow's
// plan too, but no welcome. Sample data, no sign-in; the database half is FIRST-NIGHT's own test.
const TIMES = [
  { name: '8:30pm', day: '2026-12-30', at: '20:30' },
  { name: '10:59pm', day: '2026-12-30', at: '22:59' },
  { name: '11:20pm', day: '2026-12-30', at: '23:20' },
  { name: '12:30am', day: '2026-12-31', at: '00:30' },
];

for (const t of TIMES) {
  test(`FIRST-NIGHT: a new member's Today at ${t.name}`, async ({ page }, testInfo) => {
    const seen = watch(page);
    await page.goto(`/dev/today?new&nocity&date=${t.day}&at=${t.at}`);
    await expect(page.getByText(/^Welcome, Muheez\. Your first day starts tomorrow at Fajr\.$/)).toBeVisible();
    await expect(page.getByText(/Your result comes in a few minutes/)).toHaveCount(0);
    await expect(page.getByText(/· Locked/)).toHaveCount(0);
    await expect(page.getByText('actions tomorrow')).toBeVisible();
    await expect(page.getByRole('checkbox')).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
    await checkScreen(page, testInfo, seen, `first-night-${t.at.replace(':', '')}`, 'Today');
  });
}

test('FIRST-NIGHT: an existing member with no actions, after the lock: tomorrow, but no welcome', async ({ page }) => {
  await page.goto('/dev/today?new=quiet&nocity&date=2026-12-30&at=23:20');
  await expect(page.getByText('actions tomorrow')).toBeVisible();
  await expect(page.getByText(/Your first day starts tomorrow/)).toHaveCount(0);
  await expect(page.getByText(/Your result comes in a few minutes/)).toHaveCount(0);
});
