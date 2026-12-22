import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, test, type Page } from '@playwright/test';
import { checkScreen, watch } from './support';

// A11Y-TARGET (#27, 22 Dec): on Today nothing she tabs to hides under the tab bar (a laptop has none) and "···" is easy to hit; in the
// month's plan, Keep / Change / Drop work with the arrow keys. A made-up member; every answer is given here.
const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
const LOOKS = ['plain', 'dawn', 'dusk'] as const;
const space = { id: '00000000-0000-4000-8000-0000000a1101', name: 'Synthetic Space', slug: 'synthetic', status: 'active', logo_url: null };
const user = { id: '00000000-0000-4000-8000-0000000a1102', email: 'a11y-target@example.test', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2027-01-01T00:00:00Z' };
const DAY = '2027-01-04';
const day = {
  day: DAY, now: `${DAY}T12:00:00Z`, lock_at: `${DAY}T22:00:00Z`, time_zone: 'Africa/Lagos', standard_pct: 80,
  tasks: Array.from({ length: 12 }, (_, i) => ({ id: `a11y-${i}`, title: `Action ${i + 1}`, anchor: 'evening', at_time: null, must: false, goal_id: 'a11y-goal', pillar: 'learning', done: false })),
  result: null, yesterday: null, stats: { coins: 0, xp: 100, streak: 0, best_streak: 0 },
  week: { on_track: 0, closed: 0 }, family: null, has_goals: true, plan_month: null,
};

async function openToday(page: Page) {
  const expires = Math.floor(Date.now() / 1000) + 3600;
  const jwt = [{ alg: 'HS256', typ: 'JWT' }, { sub: user.id, exp: expires, role: user.role }].map((part) => Buffer.from(JSON.stringify(part)).toString('base64url')).join('.') + '.test';
  await page.addInitScript(({ user, jwt, expires }) => {
    localStorage.setItem('wmt-auth', JSON.stringify({ access_token: jwt, refresh_token: 'synthetic', expires_at: expires, token_type: 'bearer', user }));
  }, { user, jwt, expires });
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET, POST, OPTIONS' };
  await page.route('**/auth/v1/**', (route) => route.fulfill({ status: 200, json: user, headers: cors }));
  await page.route('**/rest/v1/**', async (route) => {
    const request = route.request();
    if (request.method() === 'OPTIONS') { await route.fulfill({ status: 204, headers: cors }); return; }
    const values: Record<string, unknown> = {
      memberships: [{ role: 'member', space }], onboarding: { step: 6, focus: [], blockers: [], completed_at: '2027-01-04T08:00:00Z' },
      'rpc/my_day': day, 'rpc/my_belt': { belt: 'white', unseen: null },
    };
    const value = values[new URL(request.url()).pathname.replace('/rest/v1/', '')] ?? (request.headers().accept?.includes('object+json') ? null : []);
    await route.fulfill({ status: 200, json: value, headers: cors });
  });
  await page.goto('/today');
  await expect(page.getByRole('checkbox')).toHaveCount(12);
  await page.waitForLoadState('networkidle');
}

async function inLook(page: Page, look: string) {
  const showing = (await page.locator('html').getAttribute('data-look')) ?? 'plain';
  if (process.env.LOOKS_ON === '1') expect(showing).toBe(look);
  else test.skip(look !== 'plain' && showing !== look, 'this build has Looks off (VITE_LOOKS), so only Plain shows');
}

const violations = (page: Page, options: object) => page.evaluate(async (given) =>
  (await (window as unknown as { axe: { run: (o: object) => Promise<{ violations: Array<{ id: string; nodes: Array<{ target: unknown }> }> }> } }).axe.run(given))
    .violations.map((v) => `${v.id}: ${JSON.stringify(v.nodes.map((n) => n.target))}`), options);

test('A11Y-TARGET: tabbing through Today never lands on something under the tab bar', async ({ page }) => {
  await openToday(page);
  const hidden: string[] = [];
  let actions = 0;
  for (let i = 0; i < 52; i += 1) {
    await page.keyboard.press('Tab');
    const on = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement;
      const bar = document.querySelector('[data-tab-bar]');
      if (el === document.body || el.closest('nav[aria-label="Main"]')) return null;
      return { name: el.getAttribute('aria-label') ?? el.textContent ?? '', under: Math.round(el.getBoundingClientRect().bottom - (bar?.getBoundingClientRect().top ?? window.innerHeight)), action: el.getAttribute('role') === 'checkbox' };
    });
    if (on?.action) actions += 1;
    if (on && on.under > 0) hidden.push(`${on.name}: ${on.under}px under the tab bar`);
  }
  expect(actions).toBeGreaterThanOrEqual(12);
  expect(hidden).toEqual([]);
});

test('A11Y-TARGET: "···" can be tapped across 44 px', async ({ page }) => {
  await openToday(page);
  const more = page.getByRole('button', { name: 'When do you usually do Action 3?' });
  await more.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  const reach = await more.evaluate((el) => {
    const box = el.getBoundingClientRect();
    const hit = (x: number) => document.elementFromPoint(x, box.top + box.height / 2)?.closest('button') === el;
    let width = 0;
    for (let x = Math.floor(box.left) - 10; x < box.right + 10; x += 1) if (hit(x + 0.5)) width += 1;
    return { width, height: box.height };
  });
  expect(reach.width).toBeGreaterThanOrEqual(44);
  expect(reach.height).toBeGreaterThanOrEqual(44);
});

test('A11Y-TARGET: Keep, Change and Drop are one stop, and the arrow keys choose', async ({ page }) => {
  // The plan's window: the last day of the month, after noon.
  await page.clock.setFixedTime(new Date('2027-01-31T14:00:00Z'));
  await page.goto('/dev/goals/plan');
  const group = page.getByRole('radiogroup').first();
  const answer = (name: string) => group.getByRole('radio', { name });
  await expect(answer('Keep')).toBeChecked();
  await answer('Keep').focus();
  await page.keyboard.press('ArrowRight');
  await expect(answer('Change')).toBeChecked();
  await expect(answer('Change')).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(answer('Drop')).toBeChecked();
  await page.keyboard.press('ArrowRight');
  await expect(answer('Keep')).toBeChecked();
  await page.keyboard.press('ArrowLeft');
  await expect(answer('Drop')).toBeChecked();
  // The next goal is its own group, one Tab away, and wasn't touched.
  await page.keyboard.press('Tab');
  await expect(page.getByRole('radiogroup').nth(1).getByRole('radio', { name: 'Keep' })).toBeFocused();
  await expect(page.getByRole('radiogroup').nth(1).getByRole('radio', { name: 'Keep' })).toBeChecked();
  // The tap area, not the painted box.
  const box = await answer('Drop').boundingBox();
  expect(box!.height).toBeGreaterThanOrEqual(44);
});

for (const look of LOOKS) {
  test(`A11Y-TARGET: Today and the month's plan, screens in ${look}`, async ({ page }, testInfo) => {
    const seen = watch(page);
    await page.addInitScript((choice) => window.localStorage.setItem('wmt.look', choice), look);
    await openToday(page);
    await inLook(page, look);
    await checkScreen(page, testInfo, seen, `a11y-target-today-${look}`, 'Today');
    await page.evaluate(axe);
    expect(await violations(page, {})).toEqual([]);
    // The tab bar always covers part of some row until she scrolls; without it, every target has its room.
    await page.evaluate(() => { const bar = document.querySelector<HTMLElement>('[data-tab-bar]'); if (bar) bar.parentElement!.style.display = 'none'; });
    expect(await violations(page, { runOnly: { type: 'rule', values: ['target-size'] } })).toEqual([]);

    await page.clock.setFixedTime(new Date('2027-01-31T14:00:00Z'));
    await page.goto('/dev/goals/plan');
    await page.getByRole('radio', { name: 'Drop' }).first().check({ force: true });
    await checkScreen(page, testInfo, seen, `a11y-target-plan-${look}`);
    await page.evaluate(axe);
    expect(await violations(page, { rules: { region: { enabled: false }, 'landmark-one-main': { enabled: false } } })).toEqual([]);
  });
}
