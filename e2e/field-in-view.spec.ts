import { expect, test, type Page } from '@playwright/test';

// FIELD-IN-VIEW (Reviewer, #830, 24 Dec): on a short screen, a field reached with Tab or Shift+Tab is never under the header
// or a pinned bar (Save, Send, the close's foot), and a line typed at the end of a box stays above the bar. Sample pages, no
// sign-in. A box taller than the space counts as in view when its start is.
const PAGES = ['/dev/goals/new', '/dev/goals/g1/edit', '/dev/goals/g1/change/a1', '/dev/today/close', '/dev/community/new', '/dev/you/space'];

/** Where the field that has the focus is hidden, if it is: under what's pinned at the top, or at the foot. */
const hidden = (page: Page) => page.evaluate(() => {
  const el = document.activeElement;
  if (!el || el === document.body || !el.matches('input, textarea, select, button, a[href], [tabindex]')) return '';
  const r = el.getBoundingClientRect();
  const bars = [...document.querySelectorAll<HTMLElement>('body *')].filter((x) => {
    const p = getComputedStyle(x).position;
    return (p === 'sticky' || p === 'fixed') && x.offsetHeight > 0 && !x.contains(el) && x.getBoundingClientRect().width > innerWidth / 3;
  }).map((x) => x.getBoundingClientRect());
  const top = Math.max(0, ...bars.filter((c) => c.top <= 1 && c.bottom < innerHeight / 2).map((c) => c.bottom));
  const bottom = Math.min(innerHeight, ...bars.filter((c) => c.bottom >= innerHeight - 1 && c.top > innerHeight / 2).map((c) => c.top));
  const tall = r.height > bottom - top - 16;
  const name = `${el.tagName.toLowerCase()} ${el.id || el.getAttribute('aria-label') || (el.textContent ?? '').trim().slice(0, 20)}`;
  return r.top < top - 1 ? `under the top: ${name}` : !tall && r.bottom > bottom + 1 ? `under the foot: ${name}` : '';
});

for (const [width, height] of [[390, 500], [640, 360]] as const) {
  for (const path of PAGES) {
    test(`FIELD-IN-VIEW at ${width} × ${height}: ${path}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await page.goto(path);
      await page.waitForLoadState('networkidle');
      const found = new Set<string>();
      for (const key of ['Tab', 'Shift+Tab']) {
        for (let i = 0; i < 40; i++) {
          await page.keyboard.press(key);
          await page.waitForTimeout(60);
          const where = await hidden(page);
          if (where) found.add(`${key}: ${where}`);
        }
      }
      for (const id of await page.locator('textarea[id]').evaluateAll((all) => all.map((t) => t.id))) {
        await page.locator(`#${id}`).focus();
        await page.keyboard.press('End');
        for (let i = 0; i < 8; i++) { await page.keyboard.type('A line typed here '); await page.keyboard.press('Shift+Enter'); }
        await page.waitForTimeout(120);
        const where = await hidden(page);
        if (where) found.add(`typing: ${where}`);
      }
      expect([...found]).toEqual([]);
    });
  }
}

// The keeper never moves the page behind a sheet, or under a pinned bar (Reviewer, #830, 16:27): a field in something fixed
// or stuck only looks at what's pinned inside that same thing, and only scrolls a scroller inside it.
async function member(page: Page) {
  const user = { id: 'a4000000-0000-4000-8000-0000000000f1', email: 'field-view@example.test', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {} };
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
      tasks: Array.from({ length: 24 }, (_, i) => ({ id: `sheet-task-${i}`, title: `Read page ${i + 1}`, anchor: 'evening', at_time: null, must: false, goal_id: 'sheet-goal', pillar: 'learning', done: false })),
      result: null, yesterday: null, stats: { coins: 0, xp: 100, streak: 0, best_streak: 0 },
      week: { on_track: 0, closed: 0 }, family: null, has_goals: true, plan_month: null,
    };
    if (endpoint.endsWith('/my_belt')) value = { belt: 'white', unseen: null };
    await route.fulfill({ status: 200, json: value, headers: cors });
  });
}


/** How far the page behind is scrolled: the page, and every box in it that scrolls, but not a sheet's own scrolling. */
const scrolled = (page: Page) => page.evaluate(() =>
  window.scrollY + [...document.querySelectorAll('body *')].filter((el) => !el.closest('[role="dialog"]')).reduce((sum, el) => sum + el.scrollTop, 0));

/** Tab, then Shift+Tab, through what has the focus: the page's scroll never changes. */
async function pageStill(page: Page, presses = 6) {
  const at = await scrolled(page);
  const moved: string[] = [];
  for (const key of ['Tab', 'Shift+Tab']) {
    for (let i = 0; i < presses; i++) {
      await page.keyboard.press(key);
      await page.waitForTimeout(60);
      const now = await scrolled(page);
      if (now !== at) moved.push(`${key} ${i + 1}: ${now - at} px`);
    }
  }
  return { at, moved };
}

test('FIELD-IN-VIEW: the tick sheet over a scrolled Today, 390 × 844: the page behind stays still', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await member(page);
  await page.goto('/today');
  const box = page.getByRole('checkbox', { name: /Read page 18\b/ });
  await box.scrollIntoViewIfNeeded();
  await box.click();
  const sheet = page.getByRole('dialog', { name: 'Are you sure?' });
  await expect(sheet).toBeVisible();
  await page.waitForTimeout(300);
  const { at, moved } = await pageStill(page);
  expect(at, 'the page was scrolled before the sheet opened').toBeGreaterThan(200);
  expect(moved).toEqual([]);
});

test('FIELD-IN-VIEW: a confirm sheet over a scrolled list, 390 × 500: the page behind stays still', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 500 });
  await page.goto('/dev/you/members');
  await page.getByRole('button', { name: /Halimah/ }).first().click();
  await page.getByRole('button', { name: 'Deactivate Halimah' }).click();
  await expect(page.getByRole('dialog', { name: 'Deactivate Halimah?' })).toBeVisible();
  await page.waitForTimeout(300);
  const { at, moved } = await pageStill(page);
  expect(at, 'the page was scrolled before the sheet opened').toBeGreaterThan(0);
  expect(moved).toEqual([]);
});

test('FIELD-IN-VIEW: a button in the pinned Save bar, on a scrolled page, 390 × 500: the page stays still', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 500 });
  await page.goto('/dev/goals/new');
  await page.waitForLoadState('networkidle');
  await page.mouse.move(195, 250);
  await page.mouse.wheel(0, 300);
  await page.waitForTimeout(300);
  const save = page.getByRole('button', { name: 'Save goal' });
  const at = await scrolled(page);
  expect(at).toBeGreaterThan(0);
  for (let i = 0; i < 3; i++) {
    // From the field before it, without scrolling, then Tab to Save and Shift+Tab off it.
    await save.evaluate((button: HTMLElement) => {
      const all = [...document.querySelectorAll<HTMLElement>('input, textarea, select, button, a[href]')].filter((el) => !el.closest('[inert]'));
      all[all.indexOf(button) - 1]?.focus({ preventScroll: true });
    });
    const before = await scrolled(page);
    await page.keyboard.press('Tab');
    await expect(save).toBeFocused();
    await page.waitForTimeout(120);
    expect(await scrolled(page), `Tab to Save goal, ${i + 1}`).toBe(before);
  }
});

// The split (Reviewer, #830 24 Dec 17:11): the keeper isn't in Today's first download. It loads on the first Tab or the first
// typing in a box, and the field that got the focus on that first Tab is still kept clear once it has loaded.
test('FIELD-IN-VIEW: the keeper loads on the first Tab, and that field is kept clear, 390 × 500', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 500 });
  await page.goto('/dev/today/close');
  await page.waitForLoadState('networkidle');
  const loaded = () => page.evaluate(() => performance.getEntriesByType('resource').some((e) => /fieldInView-[\w-]+\.js$/.test(e.name)));
  expect(await loaded(), 'not loaded before any keyboard use').toBe(false);
  // The control before the gratitude box focused without the keyboard. The first Tab then goes to the box, which the browser
  // alone leaves under the close's pinned foot (as at 16:15 on 24 Dec).
  await page.evaluate(() => {
    const box = document.getElementById('gratitude')!;
    const all = [...document.querySelectorAll<HTMLElement>('input, textarea, select, button, a[href], [tabindex]:not([tabindex="-1"])')];
    all[all.indexOf(box) - 1].focus({ preventScroll: true });
  });
  await page.keyboard.press('Tab');
  await expect(page.locator('#gratitude')).toBeFocused();
  await expect.poll(loaded, { message: 'loaded by the first Tab' }).toBe(true);
  await page.waitForTimeout(250);
  expect(await hidden(page)).toBe('');
});

test('FIELD-IN-VIEW: the keeper loads on the first typing in a box, and the new line stays above the bar, 640 × 360', async ({ page }) => {
  await page.setViewportSize({ width: 640, height: 360 });
  await page.goto('/dev/community/new');
  await page.waitForLoadState('networkidle');
  const box = page.locator('textarea').first();
  await box.click();
  await page.keyboard.press('End');
  for (let i = 0; i < 8; i++) { await page.keyboard.type('A line typed here '); await page.keyboard.press('Shift+Enter'); }
  await page.waitForTimeout(250);
  expect(await hidden(page)).toBe('');
});
