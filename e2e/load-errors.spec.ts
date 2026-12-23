import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, test } from '@playwright/test';
import { checkScreen, hasMember, signIn, watch } from './support';

// UX-TRUTH, B-01 (UX audit, 22 Dec): with the member's reads failing, each screen says it couldn't load and offers
// "Try again", and never states an empty fact. src/routes/loadErrors.test.tsx covers every screen; these are the tabs
// and the money page, in each look and width.
const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');

const SCREENS = [
  { path: '/goals', title: 'Goals', what: 'your goals', never: /0 goals|starts with one goal/ },
  { path: '/you', title: 'You', what: 'your streak, XP and belt', never: /0 of 7 days|White belt/ },
  { path: '/you/membership', title: 'Membership', what: 'your membership', never: /NOT STARTED YET|No payments yet/ },
  { path: '/you/grace', title: 'Leave and grace', what: 'your leave days', never: /leave days? left|None needed right now/ },
  { path: '/notifications', title: 'Notifications', what: 'your notifications', never: /Nothing yet/ },
  { path: '/community', title: 'Community', what: 'the posts', never: /No posts yet/ },
  { path: '/grow/learn', title: 'Grow', what: 'your courses', never: /Learn is unavailable/ },
  { path: '/today/close', title: 'Close your day', what: 'your day', never: /Close my day/ },
];
/** What the app needs before any screen opens. Everything else fails while `down` is true. */
const OPENING = /\/(memberships|profiles|space_settings)\b|\/rpc\/(my_spaces|today_start|is_|my_role)|onboarding/;

for (const look of ['plain', 'dawn', 'dusk'] as const) {
  test(`B-01: a failed read says so, and "Try again" brings it back, in ${look}`, async ({ page }, testInfo) => {
    test.skip(!hasMember(), 'needs the test member');
    test.slow();
    const seen = watch(page);
    let down = true;
    await page.route('**/rest/v1/**', (route) => {
      const request = route.request();
      if (!down || request.method() === 'OPTIONS' || OPENING.test(request.url())) return route.fallback();
      return route.fulfill({ status: 500, headers: { 'access-control-allow-origin': '*' }, json: { code: 'XX000', message: 'down' } });
    });
    await signIn(page);
    await page.addInitScript((choice) => window.localStorage.setItem('wmt.look', choice), look);

    for (const { path, title, what, never } of SCREENS) {
      down = true;
      await page.goto(path);
      const shown = (await page.locator('html').getAttribute('data-look')) ?? 'plain';
      if (process.env.LOOKS_ON === '1') expect(shown).toBe(look);
      else test.skip(look !== 'plain' && shown !== look, 'this build has Looks off (VITE_LOOKS), so only Plain shows');

      const error = page.getByRole('alert').filter({ hasText: `We couldn't load ${what}. Check your connection and try again.` });
      await expect(error).toBeVisible({ timeout: 15_000 });
      await expect(page.getByText(never)).toHaveCount(0);
      const again = error.getByRole('button', { name: 'Try again' });
      expect((await again.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      await checkScreen(page, testInfo, seen, `load-error-${title.toLowerCase().replace(/\W+/g, '-')}-${look}`, title);
      await page.evaluate(axe);
      expect(await page.evaluate(async () =>
        (await (window as unknown as { axe: { run: (o: object) => Promise<{ violations: Array<{ id: string; nodes: Array<{ target: unknown }> }> }> } }).axe.run({
          // The tab bar covers part of whichever row is at its edge until she scrolls (A11Y-TARGET).
          rules: { 'target-size': { enabled: false } },
        })).violations.map((v) => `${v.id}: ${JSON.stringify(v.nodes.map((n) => n.target))}`)), path).toEqual([]);

      down = false;
      await again.click();
      await expect(error).toHaveCount(0);
    }
  });
}
