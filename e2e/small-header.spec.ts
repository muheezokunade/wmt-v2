import { expect, test } from '@playwright/test';

/** #830: on a 360 phone "Opens 30 Dec" (now 26) pushed Menu to a second row when the answer came, and a tap on Menu landed on Sign in. */
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
for (const open of [false, true]) {
  test(`the website's header stays on one row and nothing in it moves, sign-ups ${open ? 'open' : 'closed'}`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== '390', 'its own widths, once');
    await page.clock.setFixedTime(new Date('2026-12-25T12:00:00+01:00'));
    let answer = () => {};
    let asked = Promise.resolve();
    await page.route(/rpc\/season_open/, async (route) => {
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
      await asked;
      return route.fulfill({ json: open, headers: cors });
    });
    for (const width of [320, 350, 351, 360, 374, 375, 390]) {
      asked = new Promise((done) => { answer = done; });
      await page.setViewportSize({ width, height: 640 });
      await page.goto('/rules');
      const header = page.getByRole('banner');
      await expect(header.getByRole('link', { name: 'Sign in' })).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      const places = () => header.evaluate((el) => {
        const at = (x: Element | null | undefined) => { const r = x?.getBoundingClientRect(); return r?.width ? [r.x, r.y, r.width, r.height].map(Math.round) : null; };
        return { sign: at(el.querySelector('a[href="/signin"]')), menu: at(el.querySelector('button')), join: at(el.querySelector('a[href="/join/2027"]')), height: Math.round(el.getBoundingClientRect().height) };
      });
      const before = await places();
      answer();
      const join = header.locator('a[href="/join/2027"]').first();
      await expect(join).toHaveText(open ? 'Join WMT' : 'Opens 26 Dec');
      await page.waitForTimeout(150);
      const after = await places();
      expect(after.height, `${width}: one row`).toBe(76);
      expect([after.sign, after.menu], `${width}: Sign in and Menu`).toEqual([before.sign, before.menu]);
      if (width <= 374) expect(after.join, `${width}: Join`).toEqual(before.join);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${width}: sideways`).toBe(0);
    }
  });
}
