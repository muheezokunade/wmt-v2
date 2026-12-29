import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, test, type Page } from './helpers/test';

// BOOT-RECOVERY (#27, 22 Dec): when the app can't open, the member sees why and has a way out, and it never reloads in a loop.
// /signin needs no sign-in. The service worker is refused, so every file really comes from here.
const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
const ENTRY = /\/assets\/index-[^/]+\.js$/;
const APP = /\/assets\/App-[^/]+\.js$/;
/** The page's own file: by then the app has drawn its "Skip to content" link, and nothing anyone can see. */
const PAGE = /\/assets\/SignIn-[^/]+\.js$/;
const STYLES = /\/assets\/index-[^/]+\.css$/;
const STAMP = 'wmt.reloadedForNewVersion';
const notice = (page: Page) => page.locator('#wmt-boot');

/** Counts how often the page is opened, the first time included. */
async function ready(page: Page): Promise<() => number> {
  let opened = 0;
  await page.route('**/sw.js', (route) => route.fulfill({ status: 404, body: '' }));
  page.on('request', (request) => { if (request.isNavigationRequest() && request.frame() === page.mainFrame()) opened += 1; });
  return () => opened;
}
const gone = (page: Page, file: RegExp) => page.route(file, (route) => route.fulfill({ status: 404, contentType: 'text/html', body: '<!doctype html>' }));
const hangs = (page: Page, file: RegExp) => page.route(file, () => new Promise(() => undefined));
/** As the installed app: its launch splash covers the page until something takes it away. */
const installed = (page: Page) => page.addInitScript(() => {
  document.addEventListener('DOMContentLoaded', () => document.getElementById('wmt-splash')?.setAttribute('style', 'display:grid;position:fixed;inset:0;z-index:9999;background:#0c0d10'));
});

test.beforeEach(({ baseURL }, testInfo) => {
  test.skip(testInfo.project.name !== '390' && !/ in (plain|dawn|dusk)$/.test(testInfo.title), 'the same at every width');
  test.skip(/:51\d\d\b/.test(baseURL ?? ''), 'needs a build: a dev server has other file names');
});

for (const [what, file] of [['the first script', ENTRY], ['the app itself', APP]] as const) {
  test(`BOOT-RECOVERY: ${what} is gone: one reload, then a way out that the splash doesn't cover`, async ({ page }) => {
    const opened = await ready(page);
    await installed(page);
    await gone(page, file);
    await page.goto('/signin', { waitUntil: 'commit' });
    await expect(notice(page).getByRole('button', { name: 'Try again' })).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('#wmt-splash')).toHaveCount(0);
    // Longer than all the reloads that used to follow, seconds apart.
    await page.waitForTimeout(10_000);
    expect(opened()).toBe(2);
    // Her own tap always works, and once the files are there the app opens.
    await page.unroute(file);
    await notice(page).getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByLabel('Email', { exact: true })).toBeVisible();
    await expect(notice(page)).toBeHidden();
  });
}

for (const [what, file] of [['the first script', ENTRY], ['the app itself', APP], ['the page itself', PAGE], ['the styles', STYLES]] as const) {
  test(`BOOT-RECOVERY: ${what} never arrives: a word by 5 seconds, a button by 10`, async ({ page }) => {
    const opened = await ready(page);
    await installed(page);
    await hangs(page, file);
    await page.goto('/signin', { waitUntil: 'commit' });
    await expect(notice(page)).toContainText('Still opening', { timeout: 6_000 });
    await expect(notice(page).getByRole('button')).toHaveCount(0);
    await expect(notice(page).getByRole('button', { name: 'Try again' })).toBeVisible({ timeout: 6_000 });
    expect(opened()).toBe(1);
  });
}

// LAUNCH-NIGHT (#27, 22 Dec): on a slow phone the Join page's own stylesheet (one the app asks for after the page's own)
// was still on its way at 5 seconds. "Still opening…" swapped it out, the app waited for it for ever, and the page never
// opened. Now only the page's own stylesheets are swapped, and the page opens once its stylesheet is in.
test('BOOT-RECOVERY: a stylesheet the app asked for later, slow past 5 seconds, still lets the page open', async ({ page }) => {
  await ready(page);
  let held = 0;
  await page.route(/\/assets\/(?!index-)[^/]+\.css$/, async (route) => {
    held += 1;
    await new Promise((done) => setTimeout(done, 7_000));
    await route.continue();
  });
  await page.goto('/signin', { waitUntil: 'commit' });
  await expect(notice(page)).toContainText('Still opening', { timeout: 6_000 });
  await expect(page.getByLabel('Email', { exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(notice(page)).toBeHidden();
  expect(held).toBeGreaterThan(0);
});

test('BOOT-RECOVERY: offline, it says so and waits for the connection instead of reloading', async ({ page, context }) => {
  const opened = await ready(page);
  // The page is here, its app is not, and the connection has gone.
  await page.route(APP, async (route) => { await context.setOffline(true); await route.abort('internetdisconnected'); });
  await page.goto('/signin', { waitUntil: 'commit' });
  await expect(notice(page)).toContainText("You're offline", { timeout: 10_000 });
  expect(opened()).toBe(1);
  await page.unroute(APP);
  await context.setOffline(false);
  await expect(page.getByLabel('Email', { exact: true })).toBeVisible();
  expect(opened()).toBe(2);
});

// #27, 23 Dec: on a real phone a dropped line still reads as online. The app reloaded itself into the browser's own error page.
test('BOOT-RECOVERY: the line drops while the app opens: no reload, it says so, and opens when the line is back', async ({ page }) => {
  const opened = await ready(page);
  await page.route(APP, async (route) => { await page.route('**/*', (r) => r.abort('connectionreset')); await route.abort('connectionreset'); });
  await page.goto('/signin', { waitUntil: 'commit' });
  await expect(notice(page)).toContainText("WMT couldn't open", { timeout: 10_000 });
  await expect(notice(page)).not.toContainText('version');
  await notice(page).getByRole('button', { name: 'Try again' }).click();
  await expect(notice(page)).toContainText('No connection. Check your internet and try again.');
  expect(opened()).toBe(1);
  await page.unroute('**/*');
  await page.unroute(APP);
  // By itself, with no tap: nothing was on the screen to lose.
  await expect(page.getByLabel('Email', { exact: true })).toBeVisible({ timeout: 15_000 });
  expect(opened()).toBe(2);
});

test('NO-SELF-RELOAD: the line drops with a page up: the next page says so and stays', async ({ page }) => {
  // /contact had no error screen of its own: it showed the router's note to programmers.
  const opened = await ready(page);
  await page.goto('/signin');
  await expect(page.getByLabel('Email', { exact: true })).toBeVisible();
  await page.route('**/*', (r) => r.abort('connectionreset'));
  await page.evaluate(() => { history.pushState({}, '', '/contact'); dispatchEvent(new PopStateEvent('popstate', { state: {} })); });
  await expect(page.getByText('Check your internet and try again.')).toBeVisible();
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByText('No connection. Check your internet and try again.')).toBeVisible();
  expect(opened()).toBe(1);
  await page.unroute('**/*');
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('heading', { level: 1, name: /contact|talk|touch/i })).toBeVisible();
  expect(opened()).toBe(2);
});

// OWN-FILES (29 Dec): Cloudflare adds its own script to every page on wemovetomorrow.com, and our policy refuses it. The page took
// that for a missing file of its own: it opened twice and showed "WMT couldn't open" on the way, on every visit.
test("OWN-FILES: another company's script that can't load is not a missing file: one opening, and never the recovery screen", async ({ page }) => {
  const opened = await ready(page);
  let refused = 0;
  await page.route('https://static.example.test/**', (route) => { refused += 1; return route.abort(); });
  await page.route((url) => url.pathname === '/signin', async (route) => {
    const answer = await route.fetch();
    const html = (await answer.text()).replace('</body>', '<script type="module" src="https://static.example.test/beacon.js"></script></body>');
    const headers = answer.headers();
    delete headers['content-security-policy']; // So the script is asked for, and refused, here.
    await route.fulfill({ status: answer.status(), headers, body: html });
  });
  await page.addInitScript(() => {
    new MutationObserver(() => { if (document.getElementById('wmt-boot')) sessionStorage.setItem('seen-recovery', '1'); })
      .observe(document, { childList: true, subtree: true });
  });
  await page.goto('/signin', { waitUntil: 'commit' });
  await expect(page.getByLabel('Email', { exact: true })).toBeVisible();
  await page.waitForTimeout(3_000);
  expect(refused).toBe(1);
  expect(opened()).toBe(1);
  expect(await page.evaluate(() => sessionStorage.getItem('seen-recovery'))).toBeNull();
});

test('BOOT-RECOVERY: nothing extra shows when the app opens as it should', async ({ page }) => {
  await ready(page);
  await installed(page);
  await page.goto('/signin');
  await expect(page.getByLabel('Email', { exact: true })).toBeVisible();
  await expect(page.locator('#wmt-splash')).toHaveCount(0);
  await expect(notice(page)).toBeHidden();
});

for (const look of ['plain', 'dawn', 'dusk'] as const) {
  test(`BOOT-RECOVERY: the recovery screen in ${look}`, async ({ page }, testInfo) => {
    await ready(page);
    await page.addInitScript(([choice, stamp]) => { localStorage.setItem('wmt.look', choice); sessionStorage.setItem(stamp, String(Date.now())); }, [look, STAMP] as const);
    await gone(page, APP);
    await page.goto('/signin', { waitUntil: 'commit' });
    const button = notice(page).getByRole('button', { name: 'Try again' });
    await expect(button).toBeVisible();
    const showing = (await page.locator('html').getAttribute('data-look')) ?? 'plain';
    test.skip(look !== 'plain' && showing !== look, 'this build has Looks off (VITE_LOOKS), so only Plain shows');
    expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ path: `test-results/screens/${testInfo.project.name}/boot-recovery-${look}.png` });
    await page.evaluate(axe);
    expect(await page.evaluate(async () => (await (window as unknown as { axe: { run: () => Promise<{ violations: Array<{ id: string }> }> } }).axe.run()).violations.map((v) => v.id))).toEqual([]);
  });
}
