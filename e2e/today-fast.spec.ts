import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, test, type Page } from '@playwright/test';
import { checkScreen, watch } from './support';

// Evaluated, not added as a script tag: the page's Content-Security-Policy (AUD-07) refuses those.
const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');

// TODAY-FAST (#27, 22 Dec): a member can tick after ONE read. Made-up member and Space; every answer is given here.
const space = { id: '00000000-0000-4000-8000-0000000fa501', name: 'Synthetic Space', slug: 'synthetic', status: 'active', logo_url: null };
const user = { id: '00000000-0000-4000-8000-0000000fa502', email: 'today-fast@example.test', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2027-01-01T00:00:00Z' };
const DAY = '2027-01-04';
const day = {
  day: DAY, now: `${DAY}T12:00:00Z`, lock_at: `${DAY}T22:00:00Z`, time_zone: 'Africa/Lagos', standard_pct: 80,
  tasks: [{ id: 'fast-task', title: 'Read a page', anchor: 'evening', at_time: null, must: false, goal_id: 'fast-goal', pillar: 'learning', done: false }],
  result: null, yesterday: null, stats: { coins: 0, xp: 100, streak: 0, best_streak: 0 },
  week: { on_track: 0, closed: 0 }, family: null, has_goals: true, plan_month: null,
};
const profile = { id: user.id, first_name: 'Synthetic', gender: 'brother', time_zone: 'Africa/Lagos', prayer_city: null, prayer_country: null, prayer_method: 3, created_at: '2026-12-01T09:00:00Z' };
const onboarding = { step: 6, focus: [], blockers: [], completed_at: '2027-01-04T08:00:00Z' };
const belt = { belt: 'white', unseen: null };
const start = { spaces: [{ ...space, role: 'member' }], space_id: space.id, profile, location: null, unread: 0, onboarding, day, must_rule: false, belt, overdue: [], targets: {} };

/** Answers every read; the ones `hold` names wait until release() is called. */
async function open(page: Page, { hold, refuse = false }: { hold: (name: string) => boolean; refuse?: boolean }) {
  const expires = Math.floor(Date.now() / 1000) + 3600;
  const jwt = [{ alg: 'HS256', typ: 'JWT' }, { sub: user.id, aud: 'authenticated', role: 'authenticated', exp: expires, iat: expires - 3600 }]
    .map((part) => Buffer.from(JSON.stringify(part)).toString('base64url')).join('.') + '.test';
  await page.addInitScript(({ user, jwt, expires }) => {
    localStorage.setItem('wmt-auth', JSON.stringify({ access_token: jwt, refresh_token: 'synthetic', expires_at: expires, token_type: 'bearer', user }));
  }, { user, jwt, expires });
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET, POST, OPTIONS' };
  const asked: string[] = [];
  let release = () => undefined as void;
  const released = new Promise<void>((resolve) => { release = resolve; });
  await page.route('**/auth/v1/**', (route) => route.fulfill({ status: 200, json: user, headers: cors }));
  await page.route('**/rest/v1/**', async (route) => {
    const request = route.request();
    const name = new URL(request.url()).pathname.replace('/rest/v1/', '');
    if (request.method() === 'OPTIONS') { await route.fulfill({ status: 204, headers: cors }); return; }
    asked.push(name);
    if (hold(name)) await released;
    if (name === 'rpc/today_start' && refuse) { await route.fulfill({ status: 404, json: { message: 'not here yet' }, headers: cors }); return; }
    const values: Record<string, unknown> = { 'rpc/today_start': start, memberships: [{ role: 'member', space }], profiles: profile, onboarding, 'rpc/my_day': day, 'rpc/my_belt': belt };
    const value = values[name] ?? (request.headers().accept?.includes('object+json') ? null : []);
    await route.fulfill({ status: 200, json: value, headers: cors }).catch(() => undefined);
  });
  await page.goto('/today');
  return { asked, release };
}

test('TODAY-FAST: one read is all it takes to tick', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== '390', 'the same reads at every width');
  // Everything else is held back, so a screen that needs a second read never gets to the checkbox.
  const { asked, release } = await open(page, { hold: (name) => name !== 'rpc/today_start' });
  await expect(page.getByRole('checkbox', { name: /Read a page/ })).toBeEnabled();
  await page.getByRole('checkbox', { name: /Read a page/ }).click();
  await expect(page.getByRole('button', { name: /^Yes, Alhamdulillah$/ })).toBeVisible();
  release();
  await page.waitForLoadState('networkidle');
  expect(asked.filter((name) => name === 'rpc/today_start')).toHaveLength(1);
  // What the first read brought isn't asked for again, and the payment history isn't Today's business.
  for (const name of ['memberships', 'profiles', 'onboarding', 'prayer_locations', 'rpc/my_day', 'rpc/my_belt', 'payments']) expect(asked, name).not.toContain(name);
  expect(asked.length, asked.join(', ')).toBeLessThanOrEqual(10);
});

test('TODAY-FAST: without the first read, Today opens as it always did', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== '390', 'the same reads at every width');
  const { asked } = await open(page, { hold: () => false, refuse: true });
  await expect(page.getByRole('checkbox', { name: /Read a page/ })).toBeEnabled();
  expect(asked).toContain('rpc/my_day');
});

for (const look of ['plain', 'dawn', 'dusk'] as const) {
  test(`TODAY-FAST: Today screens in ${look}`, async ({ page }, testInfo) => {
    const seen = watch(page);
    await page.addInitScript((choice) => window.localStorage.setItem('wmt.look', choice), look);
    await open(page, { hold: () => false });
    await expect(page.getByRole('checkbox', { name: /Read a page/ })).toBeEnabled();
    const showing = (await page.locator('html').getAttribute('data-look')) ?? 'plain';
    if (process.env.LOOKS_ON === '1') expect(showing).toBe(look);
    else test.skip(look !== 'plain' && showing !== look, 'this build has Looks off (VITE_LOOKS), so only Plain shows');
    await checkScreen(page, testInfo, seen, `today-fast-${look}`, 'Today');
    await page.evaluate(axe);
    expect(await page.evaluate(async () => (await (window as unknown as { axe: { run: () => Promise<{ violations: Array<{ id: string; nodes: Array<{ target: unknown }> }> }> } }).axe.run())
      .violations.map((v) => `${v.id}: ${JSON.stringify(v.nodes.map((n) => n.target))}`))).toEqual([]);
  });
}
