import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, test } from '@playwright/test';
import { hasMember, signIn } from './support';

// UX-TRUTH, M-01 (UX audit, 22 Dec): nothing said the phone was offline, and on a connection that hangs some screens
// loaded for ever.
const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
/** What the app needs before any screen opens. */
const OPENING = /\/(memberships|profiles|space_settings)\b|\/rpc\/(my_spaces|today_start|is_|my_role)|onboarding/;

for (const look of ['plain', 'dawn', 'dusk'] as const) {
  test(`M-01: offline, a bar on the tab bar says so and nothing moves, in ${look}`, async ({ page, context }, testInfo) => {
    test.skip(!hasMember(), 'needs the test member');
    await signIn(page);
    await page.addInitScript((choice) => window.localStorage.setItem('wmt.look', choice), look);
    await page.goto('/you');
    const heading = page.locator('h1').first();
    await expect(heading).toBeVisible();
    const shown = (await page.locator('html').getAttribute('data-look')) ?? 'plain';
    test.skip(look !== 'plain' && shown !== look, 'this build has Looks off (VITE_LOOKS), so only Plain shows');
    const before = await heading.boundingBox();

    await context.setOffline(true);
    // LEFT-MENU: on a laptop it's at the foot of the menu, and a laptop isn't a phone.
    const laptop = testInfo.project.name === '1440';
    // OFFLINE_ON=1, on a build with VITE_OFFLINE: the same bar also says how old the screen is (src/lib/offline/open/words.ts).
    const bar = page.getByText(process.env.OFFLINE_ON === '1' ? /^You’re offline\. Last updated .+\.$/ : `You're offline. Ticks are saved on this ${laptop ? 'device' : 'phone'} and sent when you're back.`);
    await expect(bar).toBeInViewport({ ratio: 1 });
    expect(await heading.boundingBox()).toEqual(before);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    const tabs = (await page.getByRole('navigation', { name: 'Main' }).boundingBox())!;
    const box = (await (process.env.OFFLINE_ON === '1' ? bar.locator('..') : bar).boundingBox())!; // There, the words are inside the bar.
    if (laptop) expect(box.x >= tabs.x && box.x + box.width <= tabs.x + tabs.width && box.y > tabs.y + tabs.height, 'it sits under the menu').toBe(true);
    else expect(Math.abs(box.y + box.height - tabs.y), 'it sits on the tab bar').toBeLessThanOrEqual(1);
    await page.evaluate(axe);
    expect(await page.evaluate(async () =>
      (await (window as unknown as { axe: { run: (o: object) => Promise<{ violations: Array<{ id: string }> }> } }).axe.run({
        rules: { 'target-size': { enabled: false } },
      })).violations.map((v) => v.id))).toEqual([]);

    await context.setOffline(false);
    await expect(bar).toHaveCount(0);
  });
}

test('M-01: a connection that hangs: the screen says so after 8 seconds, and "Try again" works', async ({ page }, testInfo) => {
  test.skip(!hasMember(), 'needs the test member');
  test.skip(testInfo.project.name !== '390', 'the same at every width');
  test.slow();
  let hangs = true;
  await page.route('**/rest/v1/**', (route) => {
    const request = route.request();
    if (!hangs || request.method() === 'OPTIONS' || OPENING.test(request.url())) return route.fallback();
    return new Promise<void>(() => undefined);
  });
  await signIn(page);
  for (const [path, what] of [['/goals', 'your goals'], ['/community', 'the posts'], ['/grow/learn', 'your courses']] as const) {
    hangs = true;
    await page.goto(path);
    const error = page.getByRole('alert').filter({ hasText: `We couldn't load ${what}.` });
    await expect(error).toBeVisible({ timeout: 15_000 });
    hangs = false;
    await error.getByRole('button', { name: 'Try again' }).click();
    await expect(error).toHaveCount(0);
  }
});
