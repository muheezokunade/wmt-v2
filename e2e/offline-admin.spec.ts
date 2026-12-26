import { expect, test, type Page } from '@playwright/test';

// OFFLINE-SIZE (Reviewer, #830 26 Dec 02:56): the phone doesn't store admin pages. An admin with no connection who
// opens one gets "This page didn't load", not a blank page; Today, stored, still opens. A made-up admin, every answer
// given here; nothing leaves this browser.
const ME = { id: 'a5000000-0000-4000-8000-0000000000e2', name: 'Amina' };
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET, POST, OPTIONS' };
const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lagos' }).format(new Date());

async function signIn(page: Page, look: string) {
  await page.addInitScript((choice) => window.localStorage.setItem('wmt.look', choice), look);
  await page.context().route('**/auth/v1/**', (route) => route.fulfill({ status: 200, json: {}, headers: cors }));
  await page.context().route('**/rest/v1/**', (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const at = new URL(req.url()).pathname;
    let value: unknown = at.includes('/rpc/') || req.headers().accept?.includes('object+json') ? null : [];
    if (at.endsWith('/memberships')) value = [{ role: 'admin', space: { id: 'a5000000-0000-4000-8000-0000000000a1', slug: 'wmt', name: 'We Move Tomorrow' } }];
    if (at.endsWith('/onboarding')) value = { step: 6, focus: [], blockers: [], completed_at: '2026-01-04T08:00:00Z' };
    if (at.endsWith('/profiles') && value === null) value = { id: ME.id, first_name: ME.name, gender: 'sister', time_zone: 'Africa/Lagos', created_at: '2026-03-01T08:00:00Z' };
    if (at.endsWith('/my_day')) value = {
      day, now: new Date().toISOString(), lock_at: `${day}T22:00:00Z`, time_zone: 'Africa/Lagos', standard_pct: 80,
      tasks: ['Read a page', 'Walk 6,000 steps', 'One Python lesson'].map((title, i) => ({ id: `t${i}`, title, anchor: 'evening', at_time: null, must: false, goal_id: 'g1', pillar: 'learning', done: i === 0 })),
      result: null, yesterday: null, stats: { coins: 42, xp: 2860, streak: 12, best_streak: 20 }, week: { on_track: 0, closed: 0 }, family: null, has_goals: true, plan_month: null,
    };
    return route.fulfill({ status: 200, json: value, headers: cors });
  });
  const expires = Math.floor(Date.now() / 1000) + 3600;
  const part = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const jwt = [part({ alg: 'HS256', typ: 'JWT' }), part({ sub: ME.id, exp: expires, role: 'authenticated' }), 'test'].join('.');
  await page.goto('/signin');
  await page.evaluate((session) => localStorage.setItem('wmt-auth', session), JSON.stringify({
    access_token: jwt, refresh_token: 'synthetic', expires_at: expires, token_type: 'bearer',
    user: { id: ME.id, email: 'amina@example.test', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {} },
  }));
}

test('OFFLINE-SIZE: offline, an admin page that was never opened says it didn\'t load; Today still opens', async ({ page, context }, testInfo) => {
  test.skip(testInfo.project.name !== '390', 'the same at every width');
  await signIn(page, 'plain');
  await page.goto('/today');
  await expect(page.getByRole('checkbox').first()).toBeVisible();
  // The service worker has stored what a member needs.
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller)), { timeout: 15_000 }).toBe(true);
  await expect.poll(() => page.evaluate(async () => {
    const names = await caches.keys();
    const cache = await caches.open(names.find((name) => name.includes('precache'))!);
    return (await cache.keys()).length;
  }), { timeout: 15_000 }).toBeGreaterThan(100);
  const stored = await page.evaluate(async () => {
    const cache = await caches.open((await caches.keys()).find((name) => name.includes('precache'))!);
    return (await cache.keys()).map((request) => new URL(request.url).pathname);
  });
  expect(stored.some((path) => /\/assets\/Today-/.test(path)), 'Today is stored').toBe(true);
  expect(stored.filter((path) => /\/assets\/(Members|Payments|Families|Home)-/.test(path)), 'no admin page is stored').toEqual([]);

  await context.setOffline(true);
  await page.evaluate(() => { history.pushState({}, '', '/admin'); dispatchEvent(new PopStateEvent('popstate')); });
  await expect(page.getByRole('heading', { name: 'This page didn’t load' })).toBeVisible({ timeout: 15_000 });

  // Back on Today, from what's stored.
  await page.evaluate(() => { history.pushState({}, '', '/today'); dispatchEvent(new PopStateEvent('popstate')); });
  await expect(page.getByRole('checkbox').first()).toBeVisible();
  await context.setOffline(false);
});
