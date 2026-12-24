import { expect, test } from '@playwright/test';

test('an earned Green belt is shown on Today without reloading', async ({ page }) => {
  const user = { id: 'a4000000-0000-4000-8000-0000000000e1', email: 'g04-browser@example.test', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {} };
  const space = { id: 'a4000000-0000-4000-8000-0000000000a1', slug: 'wmt', name: 'We Move Tomorrow' };
  const expires = Math.floor(Date.now() / 1000) + 3600;
  const jwt = [Buffer.from('{"alg":"HS256","typ":"JWT"}').toString('base64url'), Buffer.from(JSON.stringify({ sub: user.id, exp: expires, role: user.role })).toString('base64url'), 'test'].join('.');
  await page.addInitScript(({ user, jwt, expires }) => {
    localStorage.setItem('wmt.remember_until', String(expires * 1000));
    localStorage.setItem('wmt-auth', JSON.stringify({ access_token: jwt, refresh_token: 'synthetic', expires_at: expires, token_type: 'bearer', user }));
  }, { user, jwt, expires });
  let earned = false;
  let seen = false;
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET, POST, OPTIONS' };
  await page.route('**/auth/v1/**', (route) => route.fulfill({ status: 200, json: user, headers: cors }));
  await page.route('**/rest/v1/**', async (route) => {
    const req = route.request();
    const endpoint = new URL(req.url()).pathname;
    if (req.method() === 'OPTIONS') { await route.fulfill({ status: 204, headers: cors }); return; }
    let value: unknown = req.headers().accept?.includes('object+json') ? null : [];
    if (endpoint.endsWith('/memberships')) value = [{ role: 'member', space }];
    if (endpoint.endsWith('/onboarding')) value = { step: 6, focus: [], blockers: [], completed_at: '2027-01-04T08:00:00Z' };
    if (endpoint.endsWith('/my_day')) value = {
      day: '2027-01-04', now: '2027-01-04T12:00:00Z', lock_at: '2027-01-04T22:00:00Z', time_zone: 'Africa/Lagos', standard_pct: 80,
      tasks: [{ id: 'g04-task', title: 'Read a page', anchor: 'evening', at_time: null, must: false, goal_id: 'g04-goal', pillar: 'learning', done: earned }],
      result: null, yesterday: null, stats: { coins: 0, xp: 3990, streak: 0, best_streak: 0 }, // XP-NOW: the ledger writes today's XP at the close; the screen adds it at once
      week: { on_track: 0, closed: 0 }, family: null, has_goals: true, plan_month: null,
    };
    if (endpoint.endsWith('/my_belt')) value = { belt: earned ? 'green' : 'yellow', unseen: earned && !seen ? { belt: 'green', reached_at: '2027-01-04T12:00:00Z' } : null };
    if (endpoint.endsWith('/set_task_done')) { expect(req.postDataJSON()).toMatchObject({ p_task: 'g04-task', p_done: true }); earned = true; value = null; }
    if (endpoint.endsWith('/mark_belt_seen')) { seen = true; value = null; }
    await route.fulfill({ status: 200, json: value, headers: cors });
  });
  await page.goto('/today');
  await expect(page.getByText('3,990', { exact: true })).toBeVisible();
  await expect(page.getByText('Yellow', { exact: true })).toBeVisible(); // TODAY-BACK: the belt's name over "belt"
  await page.getByRole('checkbox', { name: /Read a page/ }).click();
  await page.waitForTimeout(600); // as a person would: the row sits where "Yes" comes up, and a quicker second tap there is ignored (lib/secondTap.ts)
  await page.getByRole('button', { name: /^Yes, Alhamdulillah$/ }).click();
  const celebration = page.getByRole('dialog', { name: 'Green belt' });
  await expect(celebration).toBeVisible({ timeout: 5000 });
  await page.waitForTimeout(600); // as a person would: a quicker second tap on the same spot is ignored (lib/secondTap.ts)
  await expect(page.getByText('4,010', { exact: true })).toBeVisible();
  await celebration.getByRole('button', { name: 'Alhamdulillah', exact: true }).click();
  await expect(celebration).toHaveCount(0);
  await expect.poll(() => seen).toBe(true);
});
