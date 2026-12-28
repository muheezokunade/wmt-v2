// NO-REAL-ALADHAN (Reviewer, #830 28 Dec 06:50): no browser test asks the real prayer-times service. When api.aladhan.com
// answered with errors around 06:35, every spec that fails on a console error went red (weekly-story at 820 and 1440).
// Every spec imports `test` from here, so each page's prayer times come from these fixed ones. A spec that answers aladhan
// itself (prayer-note, salah-loc) still does: its page.route is matched before this context route.
import { test as base } from '@playwright/test';

export * from '@playwright/test';

/** Lagos-like times for any day and place, in Aladhan's own shape (data.timings and data.meta.timezone). */
export const FIXED_PRAYER_TIMES = { Fajr: '05:31', Sunrise: '06:48', Dhuhr: '12:40', Asr: '15:58', Maghrib: '18:39', Isha: '19:51' };

export const test = base.extend<{ fixedPrayerTimes: void }>({
  fixedPrayerTimes: [
    async ({ context }, use) => {
      await context.route(/^https:\/\/api\.aladhan\.com\//, async (route) => {
        const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
        if (route.request().method() === 'OPTIONS') { await route.fulfill({ status: 204, headers }); return; }
        await route.fulfill({ status: 200, headers, json: { code: 200, status: 'OK', data: { timings: FIXED_PRAYER_TIMES, meta: { timezone: 'Africa/Lagos' } } } });
      });
      await use();
    },
    { auto: true },
  ],
});
