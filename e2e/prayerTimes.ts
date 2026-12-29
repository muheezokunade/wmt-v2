import type { Page } from '@playwright/test';

/**
 * PRAYER-STILL (Reviewer, #830 27 Dec): the tests answer the prayer-times request themselves, so no run depends on an outside
 * service or on when its answer happens to land. Made-up times for Lagos at the end of December.
 */
export const LAGOS_TIMES = { Fajr: '05:41', Dhuhr: '12:52', Asr: '16:14', Maghrib: '18:49', Isha: '20:01' };

/**
 * Answer every prayer-times request after `ms` milliseconds, or refuse it (`'never'`), or hold it until the returned
 * `release()` is called (`'held'`).
 */
export async function answerPrayerTimes(page: Page, ms: number | 'never' | 'held', timings: Record<string, string> = LAGOS_TIMES) {
  let release = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });
  await page.route(/api\.aladhan\.com/, async (route) => {
    if (ms === 'never') return route.abort();
    if (ms === 'held') await held;
    else if (ms > 0) await new Promise((resolve) => setTimeout(resolve, ms));
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ code: 200, data: { timings, meta: { timezone: 'Africa/Lagos' } } }) }).catch(() => undefined);
  });
  return { release };
}
