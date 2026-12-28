import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, test, type Page } from '@playwright/test';

// LEFT-MENU (M-02; Muheez, 22 Dec): from 1024px the five tabs are a menu on the left. The real app, with a made-up
// member and every answer given here; nothing leaves this browser.
const ME = { id: 'a5000000-0000-4000-8000-0000000000e1', name: 'Amina' };
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET, POST, OPTIONS' };
const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lagos' }).format(new Date());
const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');

async function signIn(page: Page, look: string) {
  await page.addInitScript((choice) => window.localStorage.setItem('wmt.look', choice), look);
  await page.route('**/auth/v1/**', (route) => route.fulfill({ status: 200, json: {}, headers: cors }));
  await page.route('**/rest/v1/**', (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const at = new URL(req.url()).pathname;
    let value: unknown = at.includes('/rpc/') || req.headers().accept?.includes('object+json') ? null : [];
    if (at.endsWith('/memberships')) value = [{ role: 'member', space: { id: 'a5000000-0000-4000-8000-0000000000a1', slug: 'wmt', name: 'We Move Tomorrow' } }];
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
const menu = (page: Page) => page.getByRole('navigation', { name: 'Main' });
const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

for (const look of ['plain', 'dawn', 'dusk'] as const) {
  test(`LEFT-MENU in ${look}`, async ({ page }, testInfo) => {
    const laptop = testInfo.project.name === '1440';
    if (laptop) test.setTimeout(150_000); // five pages at three widths, the keyboard, a pop-up, offline and large text
    await signIn(page, look);
    await page.goto('/you');
    await expect(menu(page)).toBeVisible();
    const shown = (await page.locator('html').getAttribute('data-look')) ?? 'plain';
    if (process.env.LOOKS_ON === '1') expect(shown).toBe(look);
    else test.skip(look !== 'plain' && shown !== look, 'this build has Looks off (VITE_LOOKS), so only Plain shows');

    // Under 1024 nothing changes: the tab bar at the bottom.
    const bar = (await menu(page).boundingBox())!;
    if (!laptop) {
      expect(bar.y + bar.height).toBeGreaterThan(page.viewportSize()!.height - 40);
      await expect(page.getByRole('link', { name: 'We Move Tomorrow, Today' })).toHaveCount(0);
      return;
    }

    for (const [width, height] of [[1024, 768], [1280, 640], [1280, 800], [1440, 900], [1920, 1080]] as const) {
      await page.setViewportSize({ width, height });
      const nav = (await menu(page).boundingBox())!;
      const main = (await page.getByRole('main').boundingBox())!;
      expect(nav.x + nav.width, `${width}: beside the page`).toBeLessThanOrEqual(main.x);
      expect(nav.y + nav.height, `${width}x${height}: all five in view`).toBeLessThanOrEqual(height);
      expect(await fits(page), `${width}: no sideways scroll`).toBe(true);
    }
    for (const [path, tab] of [['/today', 'Today'], ['/goals', 'Goals'], ['/community', 'Community'], ['/grow/money', 'Grow'], ['/you', 'You']] as const) {
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto(path);
      await expect(menu(page).getByRole('link', { name: tab, exact: true })).toHaveAttribute('aria-current', 'page');
      await expect(menu(page).locator('[aria-current]')).toHaveCount(1);
      await page.waitForTimeout(600);
      // A page laid out for a laptop gets the board's two columns, 408 and 600, beside the menu.
      if (path === '/today') expect(await page.locator('[data-laptop]').evaluate((el) => getComputedStyle(el).gridTemplateColumns)).toBe('408px 600px');
      for (const width of [1440, 1280, 1024]) {
        await page.setViewportSize({ width, height: 900 });
        expect(await fits(page), `${path} at ${width}`).toBe(true);
        await page.screenshot({ path: `test-results/screens/${width}/laptop-menu-${tab.toLowerCase()}-${look}.png` });
      }
    }

    // A page that says data-laptop: 1,072px beside the menu from 82em, and the page's own box as wide as what's left.
    await page.goto('/goals');
    await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toBeVisible();
    await page.evaluate(() => document.querySelector('main > *')!.setAttribute('data-laptop', ''));
    for (const [width, box, inside] of [[1280, 1040, 600], [1311, 1071, 600], [1312, 1072, 1072], [1440, 1200, 1072], [1920, 1680, 1072]] as const) {
      await page.setViewportSize({ width, height: 900 });
      expect(await page.evaluate(() => {
        const main = document.querySelector('main')!;
        const pad = getComputedStyle(main);
        return [main.clientWidth, main.clientWidth - parseFloat(pad.paddingLeft) - parseFloat(pad.paddingRight)];
      }), `data-laptop at ${width}`).toEqual([box, inside]);
      expect(await fits(page), `data-laptop at ${width}`).toBe(true);
    }

    // You uses that space from 1024 already ("from-1024"), in two equal columns; the others wait for 82em.
    await page.goto('/you');
    await expect(menu(page)).toBeVisible();
    for (const width of [1024, 1180, 1280, 1311]) {
      await page.setViewportSize({ width, height: 900 });
      expect(await page.evaluate(() => document.querySelector('main')!.clientWidth), `You at ${width}`).toBe(width - 240);
      expect(await fits(page), `You at ${width}`).toBe(true);
    }

    // The keyboard: skip link, logo, then the five in order; the menu stays while the page scrolls.
    await page.setViewportSize({ width: 1280, height: 640 });
    await page.goto('/you');
    await expect(menu(page)).toBeVisible();
    // The development server moves focus to the heading on load (React runs effects twice there), so start at the top by hand.
    const skip = page.getByRole('link', { name: 'Skip to content' });
    expect(await skip.evaluate((el) => document.querySelector('a[href], button, input, [tabindex="0"]') === el)).toBe(true);
    await skip.focus();
    const stops: string[] = [];
    for (let i = 0; i < 7; i += 1) {
      if (i > 0) await page.keyboard.press('Tab');
      stops.push(await page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.textContent ?? ''));
      if (i > 0) expect(await page.evaluate(() => getComputedStyle(document.activeElement!).outlineStyle), stops[i]).not.toBe('none');
    }
    expect(stops).toEqual(['Skip to content', 'We Move Tomorrow, Today', 'Today', 'Goals', 'Community', 'Grow', 'You']);
    await page.mouse.move(800, 400);
    await page.mouse.wheel(0, 600);
    await expect(menu(page).getByRole('link', { name: 'Today' })).toBeInViewport();

    // One logo, in the menu; a pop-up covers the menu too; and with no connection the menu says so, in full.
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/today');
    await expect(page.getByRole('heading', { name: 'Today', level: 1 })).toBeVisible();
    await expect(page.locator('main header img:visible')).toHaveCount(0);
    // TODAY-DONE: the ··· has gone from Today; the tick's own sheet is the pop-up here.
    // After the day locks (11pm Lagos) no tick opens its sheet, so only this step waits for the morning, as canTick does.
    const first = page.getByRole('checkbox').first();
    if ((await first.getAttribute('aria-disabled')) === 'true') {
      test.info().annotations.push({ type: 'note', description: `${look}: the day has locked (after 11pm Lagos), so the sheet over the menu wasn't checked` });
    } else {
      await first.click();
      await expect(page.getByRole('dialog')).toBeVisible();
      expect(await page.evaluate(() => Boolean(document.elementFromPoint(80, 160)?.closest('nav')))).toBe(false);
      await page.screenshot({ path: `test-results/screens/1440/laptop-menu-sheet-${look}.png` });
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toHaveCount(0);
    }
    await page.context().setOffline(true);
    const offline = page.getByText("You're offline. Ticks are saved on this device and sent when you're back.");
    await expect(offline).toBeVisible();
    expect(await offline.evaluate((el) => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().right <= 240)).toBe(true);
    await page.screenshot({ path: `test-results/screens/1440/laptop-menu-offline-${look}.png` });
    await page.context().setOffline(false);
    await page.setViewportSize({ width: 1280, height: 640 });
    await page.goto('/you');
    await expect(menu(page)).toBeVisible();

    await page.evaluate(axe);
    const violations = await page.evaluate(async () =>
      (await (window as unknown as { axe: { run: (o: object) => Promise<{ violations: Array<{ id: string; nodes: Array<{ target: string[] }> }> }> } }).axe.run({})).violations.map((v) => `${v.id} ${v.nodes[0]!.target}`));
    expect(violations).toEqual([]);

    // Twice the text size on a short screen: every name whole, and the last one can still be reached.
    await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
    expect(await fits(page)).toBe(true);
    for (const link of await menu(page).getByRole('link').all()) expect(await link.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await menu(page).getByRole('link', { name: 'You' }).scrollIntoViewIfNeeded();
    await expect(menu(page).getByRole('link', { name: 'You' })).toBeInViewport();
    await page.screenshot({ path: `test-results/screens/1440/laptop-menu-large-text-${look}.png` });
  });
}

// The Auditor's Sunday check (#27, 23 Dec): bars that stood on the tab bar floated in the middle of a laptop's screen, the
// menu went away on the short flows, and the sky stopped at the column's edges.
test('LEFT-MENU: bars stay at the bottom, the menu stays, and the sky runs to both edges', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === '820', 'a phone and a laptop');
  const laptop = testInfo.project.name === '1440';
  const look = process.env.LOOKS_ON === '1' ? 'dawn' : 'plain';
  await signIn(page, look);
  await page.goto('/community/new');
  const publish = page.getByRole('button', { name: 'Publish' });
  await expect(publish).toBeVisible();
  for (const [width, height] of laptop ? [[1440, 640], [1024, 640], [1024, 768]] as const : [[390, 844]] as const) {
    await page.setViewportSize({ width, height });
    await page.evaluate(() => window.scrollTo(0, 0));
    const bar = (await publish.boundingBox())!;
    const floor = laptop ? height : (await menu(page).boundingBox())!.y;
    expect(bar.y + bar.height, `${width}x${height}: in view`).toBeLessThanOrEqual(floor + 1);
    // How far above the bottom of the screen it's held: the tab bar's height on a phone, nothing on a laptop.
    const held = await publish.evaluate((el) => {
      let row: Element | null = el;
      while (row && getComputedStyle(row).position !== 'sticky') row = row.parentElement;
      return row ? Math.round(parseFloat(getComputedStyle(row).bottom)) : null;
    });
    expect(held, `${width}x${height}: held above the bottom`).toBe(Math.round(height - floor));
  }
  if (!laptop) return;
  await page.setViewportSize({ width: 1440, height: 900 });
  const column = async () => page.locator('main > *').first().evaluate((el) => { const b = el.getBoundingClientRect(); return [b.x, b.width]; });
  await page.goto('/goals');
  await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toBeVisible();
  const goals = await column();
  expect(goals[1]).toBe(600);
  expect(await page.getByRole('main').evaluate((el) => { const b = el.getBoundingClientRect(); return [b.x, b.width]; })).toEqual([240, 1200]);
  if (look === 'dawn') {
    expect(await page.getByRole('main').evaluate((el) => getComputedStyle(el, '::before').width)).toBe('1200px');
    // The photo keeps the column's width, so the city stays where the words leave room for it.
    expect(await page.getByRole('main').evaluate((el) => { const photo = getComputedStyle(el, '::after'); return [photo.width, photo.maskImage.split('linear-gradient').length - 1]; })).toEqual(['600px', 2]); // it fades at its sides too
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--look-sky-drop').trim())).toBe('110px');
  }
  for (const path of ['/goals/new', '/today/close']) {
    await page.goto(path);
    await expect(menu(page)).toBeVisible();
    await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toBeVisible();
    expect(await column(), `${path}: in the same place as Goals`).toEqual(goals);
  }
});
