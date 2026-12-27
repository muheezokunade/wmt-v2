import { expect, test, type Page } from '@playwright/test';
import { answerPrayerTimes } from './prayerTimes';

/**
 * PRAYER-STILL (Reviewer, #830 27 Dec 14:54): Today's list was put in order by the prayer times, and those come from an
 * outside service. When they arrived late, after the list was on the screen, two actions swapped places ("Read 2 pages of
 * Qur'an, After Fajr" and "Morning adhkar, 6:00am") and the rows below moved, with no tap: a finger already on its way landed
 * on the other action. Now the order is chosen once, from today's times or the last ones this phone had for the same place,
 * and when today's arrive only the words change. Made-up times; the sample page.
 */
const OPEN = '/dev/today?at=12:00';
const CACHE = 'wmt.prayer-times.v1';
const timeShown = (page: Page) => page.locator('section[aria-label*="·"]').first();

/** Every row and heading on Today's list: where it is, and how tall. */
const layout = (page: Page) => page.$$eval('[data-task], section > h3', (els) => els.map((e, i) => {
  const r = e.getBoundingClientRect();
  return { key: e.getAttribute('data-task') ?? `heading ${i} ${(e.firstChild?.textContent ?? '').trim()}`, y: Math.round(r.y * 10) / 10, h: Math.round(r.height * 10) / 10 };
}));
const order = (page: Page) => page.$$eval('[data-task]', (els) => els.map((e) => e.getAttribute('data-task')!));
const moved = (a: Awaited<ReturnType<typeof layout>>, b: Awaited<ReturnType<typeof layout>>) =>
  a.map((x, i) => ({ x, y: b[i] })).filter(({ x, y }) => !y || x.key !== y.key || Math.abs(x.y - y.y) >= 1 || Math.abs(x.h - y.h) >= 1)
    .map(({ x, y }) => `${x.key} ${x.y}/${x.h} -> ${y ? `${y.key} ${y.y}/${y.h}` : 'gone'}`);

/** Today open with its done group showing, at rest. */
async function openToday(page: Page) {
  await page.goto(OPEN);
  const doneLine = page.getByRole('button', { name: /^\d+ done/ });
  await doneLine.click();
  await expect(doneLine).toHaveAttribute('aria-expanded', 'true');
  await page.waitForTimeout(250);
}

for (const late of [300, 1500, 5000, 'never'] as const) {
  test(`prayer times ${late === 'never' ? 'that never come' : `after ${late / 1000} s`}: no row or heading moves`, async ({ page }) => {
    await answerPrayerTimes(page, late);
    await openToday(page);
    const before = await layout(page);
    if (late === 'never') await page.waitForTimeout(3000);
    else await expect(timeShown(page)).toHaveCount(1, { timeout: late + 5000 });
    await page.waitForTimeout(300);
    expect(moved(before, await layout(page)), 'what moved').toEqual([]);
    if (late !== 'never') await expect(page.getByRole('checkbox', { name: /^Fajr, 5:41am/ })).toHaveCount(1);
  });
}

test('at 360 px with text at 200%, the headings keep their height when the times fill in', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await answerPrayerTimes(page, 1500);
  await page.goto(OPEN);
  await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
  await page.getByRole('button', { name: /^\d+ done/ }).click();
  await page.waitForTimeout(250);
  const before = await layout(page);
  await expect(timeShown(page)).toHaveCount(1, { timeout: 6000 });
  await page.waitForTimeout(300);
  expect(moved(before, await layout(page)), 'what moved').toEqual([]);
});

test('a tap aimed before the times arrive lands on the action it was meant for', async ({ page, hasTouch }) => {
  const times = await answerPrayerTimes(page, 'held');
  await openToday(page);   // "Read 2 pages of Qur'an" is done at noon on the sample day: its row asks before unticking
  const meant = page.getByRole('checkbox', { name: /^Read 2 pages of Qur'an/ });
  await meant.scrollIntoViewIfNeeded();
  await page.waitForTimeout(250);
  const box = (await meant.boundingBox())!;
  const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  times.release();
  await expect(timeShown(page)).toHaveCount(1, { timeout: 5000 });
  if (hasTouch) await page.touchscreen.tap(at.x, at.y);
  else await page.mouse.click(at.x, at.y);
  await expect(page.getByRole('dialog')).toContainText("Read 2 pages of Qur'an");
});

test('with the last times saved for the same place, the list starts in the order it keeps', async ({ page }) => {
  // A day's visit leaves this place's times on the phone; the next day opens with them, and today's come 1.5 s later.
  await answerPrayerTimes(page, 0);
  await page.goto(OPEN);
  await expect(timeShown(page)).toHaveCount(1);
  await page.evaluate((key) => {
    const cache = JSON.parse(window.localStorage.getItem(key) ?? '{}') as Record<string, { day: string; fajr: string }>;
    for (const place of Object.keys(cache)) cache[place] = { ...cache[place]!, day: '2000-01-01', fajr: '05:40' }; // yesterday, a minute out
    window.localStorage.setItem(key, JSON.stringify(cache));
  }, CACHE);
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await answerPrayerTimes(page, 1500);
  await page.reload();
  await page.getByRole('button', { name: /^\d+ done/ }).click();
  await page.waitForTimeout(250);
  const first = await order(page);
  const before = await layout(page);
  await expect(page.locator('section[aria-label*="·"]'), 'never yesterday\'s time as today\'s').toHaveCount(0);
  await expect(timeShown(page)).toHaveCount(1, { timeout: 6000 });
  await page.waitForTimeout(300);
  expect(await order(page), 'the same order before and after today\'s times').toEqual(first);
  expect(moved(before, await layout(page)), 'what moved').toEqual([]);
});

test('another place\'s saved times are never used', async ({ page }) => {
  await answerPrayerTimes(page, 'never');
  await openToday(page);
  const plain = await order(page);
  // Times for somewhere else, with Fajr at 7am: used, they would put Fajr after "Morning adhkar, 6:00am".
  await page.evaluate((key) => window.localStorage.setItem(key, JSON.stringify({
    'elsewhere|nowhere|3': { day: '2000-01-01', fajr: '07:00', dhuhr: '13:30', asr: '17:00', maghrib: '19:30', isha: '21:00' },
  })), CACHE);
  await page.reload();
  await page.getByRole('button', { name: /^\d+ done/ }).click();
  await page.waitForTimeout(250);
  expect(await order(page)).toEqual(plain);
  await expect(page.locator('section[aria-label*="·"]')).toHaveCount(0);
  await expect(page.getByText(/7:00AM/)).toHaveCount(0);
});
