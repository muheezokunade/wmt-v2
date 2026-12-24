import { expect, test } from '@playwright/test';
import { checkScreen, watch } from './support';

// FIRST-NIGHT (#27, 22 Dec): someone who joins on launch night has no actions that day, so there's no result to wait
// for. At 8:30pm, 10:59pm, 11:20pm (after the 11pm lock) and 12:30am, Today welcomes them and shows tomorrow's plan,
// never "Locked" or "Your result comes in a few minutes". An existing member with no actions that day gets tomorrow's
// plan too, but no welcome. Sample data, no sign-in; the database half is FIRST-NIGHT's own test.
const TIMES = [
  { name: '8:30pm', day: '2026-12-30', at: '20:30' } as { name: string; day: string; at: string; closed?: boolean },
  { name: '10:59pm', day: '2026-12-30', at: '22:59' },
  { name: '11:20pm', day: '2026-12-30', at: '23:20' },
  // DAY-ONE: as it really is a minute after the lock, when the day has closed with nothing to do.
  { name: '11:20pm, once the day has closed', day: '2026-12-30', at: '23:20', closed: true },
  { name: '12:30am', day: '2026-12-31', at: '00:30' },
];

for (const t of TIMES) {
  test(`FIRST-NIGHT: a new member's Today at ${t.name}`, async ({ page }, testInfo) => {
    const seen = watch(page);
    await page.goto(`/dev/today?new&nocity&date=${t.day}&at=${t.at}${t.closed ? '&closed' : ''}`);
    await expect(page.getByRole('region', { name: 'Next step' }).getByText(/^Welcome, Muheez\. Your first day starts tomorrow/)).toBeVisible(); // OLD-WELCOME
    await expect(page.getByText(/your result comes in a few minutes/i)).toHaveCount(0);
    await expect(page.getByText(/Ticking closed|closed at|^Closes|^Lock$|locked at|^Locked/)).toHaveCount(0);
    await expect(page.getByText('actions tomorrow')).toBeVisible();
    await expect(page.getByRole('checkbox')).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
    await checkScreen(page, testInfo, seen, `first-night-${t.at.replace(':', '')}${t.closed ? '-closed' : ''}`, 'Today');
  });
}

test('FIRST-NIGHT: an existing member with no actions, after the lock: tomorrow, but no welcome', async ({ page }) => {
  for (const closed of ['', '&closed']) {
    await page.goto(`/dev/today?new=quiet&nocity&date=2026-12-30&at=23:20${closed}`);
    await expect(page.getByText('actions tomorrow')).toBeVisible();
    await expect(page.getByText(/Your first day starts tomorrow/)).toHaveCount(0);
    await expect(page.getByText(/your result comes in a few minutes/i)).toHaveCount(0);
  }
});
