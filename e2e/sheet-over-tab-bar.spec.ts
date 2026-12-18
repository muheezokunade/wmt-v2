import { expect, test, type Page } from '@playwright/test';

// A sheet covers the tab bar, and hides what is behind it, in every look. In Dawn and Dusk, looks.css isolates <main> for its sky, which once left
// the tab bar drawn over a sheet's last buttons at phone widths (found by #524's test, 18 Dec). Synthetic member,
// every request answered here.
const LOOKS = ['plain', 'dawn', 'dusk'] as const;

async function member(page: Page) {
  const user = { id: 'a4000000-0000-4000-8000-0000000000f1', email: 'sheet-browser@example.test', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {} };
  const space = { id: 'a4000000-0000-4000-8000-0000000000a1', slug: 'wmt', name: 'We Move Tomorrow' };
  const expires = Math.floor(Date.now() / 1000) + 3600;
  const jwt = [Buffer.from('{"alg":"HS256","typ":"JWT"}').toString('base64url'), Buffer.from(JSON.stringify({ sub: user.id, exp: expires, role: user.role })).toString('base64url'), 'test'].join('.');
  await page.addInitScript(({ user, jwt, expires }) => {
    localStorage.setItem('wmt.remember_until', String(expires * 1000));
    localStorage.setItem('wmt-auth', JSON.stringify({ access_token: jwt, refresh_token: 'synthetic', expires_at: expires, token_type: 'bearer', user }));
  }, { user, jwt, expires });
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
      tasks: [{ id: 'sheet-task', title: 'Read a page', anchor: 'evening', at_time: null, must: false, goal_id: 'sheet-goal', pillar: 'learning', done: false }],
      result: null, yesterday: null, stats: { coins: 0, xp: 100, streak: 0, best_streak: 0 },
      week: { on_track: 0, closed: 0 }, family: null, has_goals: true, plan_month: null,
    };
    if (endpoint.endsWith('/my_belt')) value = { belt: 'white', unseen: null };
    await route.fulfill({ status: 200, json: value, headers: cors });
  });
}

for (const look of LOOKS) {
  test(`a sheet on Today covers the tab bar in ${look}`, async ({ page }) => {
    await member(page);
    await page.addInitScript((choice) => window.localStorage.setItem('wmt.look', choice), look);
    await page.goto('/today');
    const shown = (await page.locator('html').getAttribute('data-look')) ?? 'plain';
    if (process.env.LOOKS_ON === '1') expect(shown).toBe(look);
    else test.skip(look !== 'plain' && shown !== look, 'this build has Looks off (VITE_LOOKS), so only Plain shows');
    await expect(page.getByRole('navigation').getByRole('link', { name: 'Community' })).toBeVisible();

    await page.getByRole('checkbox', { name: /Read a page/ }).click();
    const sheet = page.getByRole('dialog', { name: 'Are you sure?' });
    await expect(sheet).toBeVisible();
    // Whatever is on top at the middle of each button is that button: nothing is drawn over the sheet.
    for (const name of ['Yes, Alhamdulillah', 'Not yet']) {
      const onTop = await sheet.getByRole('button', { name, exact: true }).evaluate((button) => {
        const box = button.getBoundingClientRect();
        return button.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
      });
      expect(onTop, `"${name}" is not covered`).toBe(true);
    }
    // And nothing shows through it: in Dusk the card surface is 6% white.
    const solid = await sheet.evaluate((el) => {
      const style = getComputedStyle(el);
      const match = /rgba\([^)]*,\s*([\d.]+)\)|\/\s*([\d.]+)\)/.exec(style.backgroundColor);
      const alpha = match ? Number(match[1] ?? match[2]) : 1;
      return alpha === 1 || style.backgroundImage.includes('gradient');
    });
    expect(solid, 'the sheet is opaque').toBe(true);
    await sheet.getByRole('button', { name: 'Not yet', exact: true }).click({ timeout: 5000 });
    await expect(sheet).toHaveCount(0);
    await expect(page.getByRole('checkbox', { name: /Read a page/ })).not.toBeChecked();
  });
}
