import { expect, test, type Page } from '@playwright/test';
import { checkScreen, watch } from './support';

// FIRST-NIGHT in a browser (Reviewer, #27 22 Dec): someone joins on launch night at 8:30pm, 10:59pm, 11:20pm or 12:30am
// (Lagos), from the Join page to their first Today. At every time: the Join page saves their place and leads to the app,
// the app offers "Join WMT 2027" with no invite link, and the first Today has no actions and nothing missed, only
// tomorrow's plan. Sample data, no sign-in (the database half is FIRST-NIGHT's own test, with wmt.test_now).
const TIMES = [
  { name: '8:30pm', at: '2026-12-30T20:30:00+01:00', day: '2026-12-30', clock: '20:30' },
  { name: '10:59pm', at: '2026-12-30T22:59:00+01:00', day: '2026-12-30', clock: '22:59' },
  // After the 11pm lock (fixed by first-night-today, #27 22 Dec): no "Your result comes in a few minutes", and the welcome.
  { name: '11:20pm', at: '2026-12-30T23:20:00+01:00', day: '2026-12-30', clock: '23:20' },
  { name: '12:30am', at: '2026-12-31T00:30:00+01:00', day: '2026-12-31', clock: '00:30' },
] as Array<{ name: string; at: string; day: string; clock: string }>;

async function sideways(page: Page) {
  return page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
}

for (const t of TIMES) {
  test(`FIRST-NIGHT: joining at ${t.name} on launch night, from Join to the first Today`, async ({ page }, testInfo) => {
    const seen = watch(page);
    await page.clock.install({ time: new Date(t.at) });
    // Sign-ups are open on launch night. The database says so (season_open); before midnight in Lagos the page's own
    // guess, without an answer, is "closed", so a build with a database address must be given the answer.
    await page.route('**/rest/v1/rpc/season_open', (route) => route.fulfill({ json: true }));

    // 1. The Join page saves the place and leads straight into the app.
    await page.goto('/dev/join/2027');
    await page.getByLabel('First name').fill('Amina');
    await page.getByLabel('WhatsApp number').fill('0801 234 5678');
    await page.getByLabel('Email').fill('amina@example.test');
    await page.getByRole('button', { name: 'Continue' }).click();
    await page.getByRole('checkbox', { name: 'Study' }).check({ force: true });
    await page.getByRole('button', { name: 'Save my place' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Your place is saved' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Open the app' })).toHaveAttribute('href', '/today');
    // The Goal-Setting Night line goes once the night is over (midnight in Lagos), never a date that has passed.
    await expect(page.getByText(/Goal-Setting Night is Wednesday 30 December/)).toHaveCount(t.day === '2026-12-30' ? 1 : 0);
    expect(await sideways(page)).toBe(false);

    // 2. Signed in and in no group: one main button joins WMT 2027, with no invite link.
    await page.goto('/dev/looks/auth/no-space');
    await expect(page.getByRole('button', { name: 'Join WMT 2027' })).toBeVisible();
    await expect(page.getByText(/Sign-ups for WMT 2027 open/)).toHaveCount(0);

    // 3. The first Today: nothing to tick and nothing missed on the day they join, only tomorrow's plan.
    await page.goto(`/dev/today?new&nocity&date=${t.day}&at=${t.clock}`);
    await expect(page.getByText(/^Welcome, Muheez\. Your first day starts tomorrow at Fajr\.$/)).toBeVisible();
    await expect(page.getByRole('list', { name: "Tomorrow's actions" }).getByRole('listitem')).not.toHaveCount(0);
    await expect(page.getByRole('checkbox')).toHaveCount(0);
    await expect(page.getByText(/missed|Missed|owes|overdue/)).toHaveCount(0);
    expect(await sideways(page)).toBe(false);
    await checkScreen(page, testInfo, seen, `first-night-${t.name.replace(/[:]/g, '')}`, 'Today');
  });
}
