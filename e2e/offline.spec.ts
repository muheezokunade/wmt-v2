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
  test(`M-01: offline, a bar on the tab bar says so and nothing moves, in ${look}`, async ({ page, context }) => {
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
    const bar = page.getByText("You're offline. Ticks are saved on this phone and sent when you're back.");
    await expect(bar).toBeInViewport({ ratio: 1 });
    expect(await heading.boundingBox()).toEqual(before);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    const tabs = (await page.getByRole('navigation', { name: 'Main' }).boundingBox())!;
    const box = (await bar.boundingBox())!;
    expect(Math.abs(box.y + box.height - tabs.y), 'it sits on the tab bar').toBeLessThanOrEqual(1);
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

// The real app with a made-up member and every answer given here, so it needs no test member.
for (const look of ['plain', 'dawn', 'dusk'] as const) {
  test(`M-01: opened with no connection, the app says so at once and opens by itself when it is back, in ${look}`, async ({ page, context }) => {
    const id = 'a4000000-0000-4000-8000-0000000000e1';
    const expires = Math.floor(Date.now() / 1000) + 3600;
    const part = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
    const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lagos' }).format(new Date());
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET, POST, OPTIONS' };
    let connected = true;
    await context.route(/\/(rest|auth)\/v1\//, (route) => {
      const request = route.request();
      if (!connected) return route.abort();
      if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
      const name = new URL(request.url()).pathname.split('/').pop();
      let json: unknown = request.headers().accept?.includes('object+json') ? null : [];
      if (name === 'memberships') json = [{ role: 'member', space: { id: 'a4000000-0000-4000-8000-0000000000a1', slug: 'wmt', name: 'We Move Tomorrow', status: 'active' } }];
      if (name === 'onboarding') json = { step: 6, focus: [], blockers: [], completed_at: '2026-01-04T08:00:00Z' };
      if (name === 'my_day') json = {
        day, now: new Date().toISOString(), lock_at: `${day}T22:00:00Z`, time_zone: 'Africa/Lagos', standard_pct: 80,
        tasks: [{ id: 't1', title: 'Read a page', anchor: 'evening', at_time: null, must: false, goal_id: 'g1', pillar: 'learning', done: false }],
        result: null, yesterday: null, stats: { coins: 0, xp: 0, streak: 0, best_streak: 0 }, week: { on_track: 0, closed: 0 }, family: null, has_goals: true, plan_month: null,
      };
      return route.fulfill({ status: 200, json, headers });
    });
    await page.goto('/signin');
    test.skip(!(await page.evaluate(() => Promise.race([navigator.serviceWorker?.ready.then(() => true), new Promise((r) => setTimeout(r, 8000, false))]))), 'needs a build: a dev server has no copy of the app on the phone');
    await page.evaluate((choice) => localStorage.setItem('wmt.look', choice), look);
    await page.evaluate((session) => localStorage.setItem('wmt-auth', session), JSON.stringify({
      access_token: [part({ alg: 'HS256', typ: 'JWT' }), part({ sub: id, exp: expires, role: 'authenticated' }), 'test'].join('.'),
      refresh_token: 'synthetic', expires_at: expires, token_type: 'bearer',
      user: { id, email: 'amina@example.test', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {} },
    }));

    connected = false;
    await context.setOffline(true);
    await page.goto('/today');
    await expect(page.getByRole('heading', { level: 1, name: "You're offline" })).toBeVisible({ timeout: 3000 });
    expect((await page.getByRole('button', { name: 'Try again' }).boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await expect(page.getByRole('button', { name: 'Sign out' })).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    // It stays: the reads that fail behind it don't turn it into "Something went wrong".
    await page.waitForTimeout(10_000);
    await expect(page.getByRole('heading', { level: 1, name: "You're offline" })).toBeVisible();
    await page.evaluate(axe);
    expect(await page.evaluate(async () =>
      (await (window as unknown as { axe: { run: () => Promise<{ violations: Array<{ id: string }> }> } }).axe.run()).violations.map((v) => v.id))).toEqual([]);

    // Its picture isn't on the phone, so axe can't judge the words on it: they are light in Plain and Dusk, dark in Dawn.
    const light = await page.evaluate(() => {
      const sum = (colour: string) => (colour.match(/[\d.]+/g) ?? []).slice(0, 3).reduce((all, x) => all + Number(x), 0);
      const words = document.querySelector('h1')!;
      return { words: sum(getComputedStyle(words).color), behind: sum(getComputedStyle(document.querySelector('#root [class*="photo"]')!).backgroundColor) };
    });
    expect(Math.abs(light.words - light.behind), `words ${light.words}, behind them ${light.behind}`).toBeGreaterThan(400);

    connected = true;
    await context.setOffline(false);
    await expect(page.getByText('Read a page').first()).toBeVisible({ timeout: 15_000 });
  });
}
