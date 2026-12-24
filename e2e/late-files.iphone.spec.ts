import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, test, type Page } from '@playwright/test';

/**
 * SAFARI-LATE (#27, 23 Dec). late-parts.spec.ts refuses a late part's own file, and every browser asks for that again. But
 * when a file that the part NEEDS can't come, Safari's engine remembers it, and never asks for that file again until the
 * page is opened afresh. So this runs in WebKit, with a server that really drops the connection: it hands on everything
 * from the build under test, except the scripts that a late part needs and the first download doesn't have. Made-up people
 * and answers.
 */
test.use({ serviceWorkers: 'block' }); // a first visit: nothing is saved on the phone yet

const user = { id: '00000000-0000-4000-8000-0000000fb502', email: 'late-files@example.test', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2027-01-01T00:00:00Z' };
const space = { id: '00000000-0000-4000-8000-0000000fb501', name: 'Synthetic Space', slug: 'synthetic', status: 'active', logo_url: null };
const DAY = '2027-01-04';
const task = (id: string, title: string) => ({ id, title, anchor: 'evening', at_time: null, must: false, goal_id: 'late-goal', pillar: 'learning', done: false });
const profile = { id: user.id, first_name: 'Synthetic', gender: 'brother', time_zone: 'Africa/Lagos', prayer_city: null, prayer_country: null, prayer_method: 3, created_at: '2026-12-01T09:00:00Z' };
const START = {
  spaces: [{ ...space, role: 'member' }], space_id: space.id, profile, location: null, unread: 0, onboarding: { step: 6, focus: [], blockers: [], completed_at: `${DAY}T08:00:00Z` },
  day: {
    day: DAY, now: `${DAY}T12:00:00Z`, lock_at: `${DAY}T22:00:00Z`, time_zone: 'Africa/Lagos', standard_pct: 80, tasks: [task('late-one', 'Read a page'), task('late-two', 'Walk a mile')],
    result: null, yesterday: null, stats: { coins: 0, xp: 100, streak: 0, best_streak: 0 }, week: { on_track: 0, closed: 0 }, family: null, has_goals: true, plan_month: null,
  },
  must_rule: false, belt: { belt: 'white', unseen: null }, overdue: [], targets: {},
};

let server: Server;
let home = '';
/** The late parts themselves. They come, and what they need doesn't: the case that Safari remembers. */
const OWN = /\/assets\/(Gate|NoActiveSpace|NoSpace|TickSheet)-[\w-]{8}\.js$/;
/** The line: with it down, what a late part needs is dropped, and nothing reaches the database. */
let down = false;
let first = new Set<string>();

/** The scripts the first opening of Today brings: index.html's own, the gate's and Today's, with all they import. */
async function firstScripts(base: string): Promise<Set<string>> {
  const get = async (path: string) => (await fetch(base + path)).text();
  const main = /<script type="module"[^>]* src="(\/assets\/[^"]+\.js)"/.exec(await get('/'))?.[1];
  test.skip(!main, 'needs a real build: the dev server has no files of its own to hold back');
  const seen = new Set<string>();
  const walk = async (path: string): Promise<void> => {
    if (seen.has(path)) return;
    seen.add(path);
    await Promise.all([...(await get(path)).matchAll(/(?:from|import)\s*["']\.\/([\w.-]+\.js)["']/g)].map((found) => walk(`/assets/${found[1]}`)));
  };
  await walk(main!);
  const named = async (name: string) => {
    for (const path of [...seen]) for (const found of (await get(path)).matchAll(new RegExp(`assets/(${name}-[\\w-]{8}\\.js)`, 'g'))) await walk(`/assets/${found[1]}`);
  };
  for (const name of ['App', 'AppGate', 'Today']) await named(name);
  return seen;
}

test.beforeAll(async ({ baseURL }) => {
  const base = (baseURL ?? 'http://localhost:5173').replace(/\/$/, '');
  first = await firstScripts(base);
  server = createServer((req, res) => {
    const path = new URL(req.url ?? '/', 'http://here').pathname;
    if (down && path.startsWith('/assets/') && path.endsWith('.js') && !first.has(path) && !OWN.test(path)) { req.socket.destroy(); return; }
    void fetch(base + (req.url ?? '/'), { headers: { accept: req.headers.accept ?? '*/*' } }).then(async (answer) => {
      res.writeHead(answer.status, { 'content-type': answer.headers.get('content-type') ?? 'application/octet-stream', 'cache-control': 'no-store' });
      res.end(Buffer.from(await answer.arrayBuffer()));
    }, () => req.socket.destroy());
  });
  await new Promise<void>((ready) => { server.listen(0, '127.0.0.1', ready); });
  home = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
test.afterAll(() => { server?.closeAllConnections(); server?.close(); });

/** Answers for the database; `sent` is every tick that reached it. */
async function answer(page: Page, start: unknown): Promise<Array<{ p_task: string; p_mutation: string }>> {
  const sent: Array<{ p_task: string; p_mutation: string }> = [];
  const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET, POST, OPTIONS' };
  await page.route('**/auth/v1/**', (route) => route.fulfill({ status: 200, json: user, headers }));
  await page.route('**/rest/v1/**', async (route) => {
    const request = route.request();
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    const name = new URL(request.url()).pathname.replace('/rest/v1/', '');
    if (name === 'rpc/set_task_done') {
      if (down) return route.abort('internetdisconnected');
      sent.push(request.postDataJSON() as (typeof sent)[number]);
    }
    return route.fulfill({ status: 200, headers, json: name === 'rpc/today_start' ? start : name === 'rpc/my_day' ? START.day : request.headers().accept?.includes('object+json') ? null : [] });
  });
  return sent;
}
async function signIn(page: Page) {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const jwt = `${[{ alg: 'HS256', typ: 'JWT' }, { sub: user.id, aud: 'authenticated', role: 'authenticated', exp }].map((part) => Buffer.from(JSON.stringify(part)).toString('base64url')).join('.')}.test`;
  await page.addInitScript((kept) => { localStorage.setItem('wmt-auth', kept); }, JSON.stringify({ access_token: jwt, refresh_token: 'synthetic', expires_at: exp, token_type: 'bearer', user }));
}
/** The line is back, and the phone says so. The part comes by itself, or "Try again" brings it. */
async function backAgain(page: Page) {
  down = false;
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await page.getByRole('button', { name: 'Try again' }).click({ timeout: 5_000 }).catch(() => undefined); // it may already have come
}

test.beforeEach(() => { down = false; });

test('signed out on a first visit: "Try again" goes on to sign in', async ({ page }) => {
  down = true;
  await page.goto(`${home}/today`);
  await expect(page.getByRole('heading', { name: 'Reconnecting…' })).toBeVisible();
  // With still no line it says the same thing, and never the error page.
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('button', { name: 'Try again' })).toBeEnabled();
  await expect(page.getByText('Something went wrong')).toHaveCount(0);
  await backAgain(page);
  await expect(page).toHaveURL(/\/signin/);
});

test('signed in with no group yet, the first screen of someone new: "Try again" opens it', async ({ page }) => {
  await signIn(page);
  await answer(page, null);
  down = true;
  await page.goto(`${home}/today`);
  await expect(page.getByRole('heading', { name: 'Reconnecting…' })).toBeVisible();
  await backAgain(page);
  await expect(page.getByRole('heading', { name: 'Reconnecting…' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
});

test('Today: the tick sheet comes after "Try again", and a tick that was waiting is sent once, not lost', async ({ page: before, browser, contextOptions }) => {
  console.log('LF', test.info().project.name, test.info().retry, 1, Date.now() % 1000000);
  await signIn(before);
  console.log('LF', test.info().project.name, test.info().retry, 2, Date.now() % 1000000);
  const early = await answer(before, START);
  // The first tick is made while nothing reaches the database, so it waits on the phone.
  console.log('LF', test.info().project.name, test.info().retry, 3, Date.now() % 1000000);
  await before.goto(`${home}/today`);
  const sure = (on: Page) => on.getByRole('button', { name: /^Yes, Alhamdulillah$/ });
  console.log('LF', test.info().project.name, test.info().retry, 4, Date.now() % 1000000);
  await before.getByRole('checkbox', { name: /Read a page/ }).click();
  console.log('LF', test.info().project.name, test.info().retry, 5, Date.now() % 1000000);
  await expect(sure(before)).toBeVisible();
  down = true;
  console.log('LF', test.info().project.name, test.info().retry, 6, Date.now() % 1000000);
  await sure(before).click();
  console.log('LF', test.info().project.name, test.info().retry, 7, Date.now() % 1000000);
  await expect(sure(before)).toHaveCount(0);
  // Opened again on a bad line, with only what the phone keeps: the tick sheet's files can't come. (Not a reload: Safari's
  // engine still has the files in memory then, and the sheet just opens.)
  console.log('LF', test.info().project.name, test.info().retry, 8, Date.now() % 1000000);
  const context = await browser.newContext({ ...contextOptions, serviceWorkers: 'block', storageState: await before.context().storageState() });
  console.log('LF', test.info().project.name, test.info().retry, 9, Date.now() % 1000000);
  const page = await context.newPage();
  const yes = sure(page);
  const box = (name: RegExp) => page.getByRole('checkbox', { name });
  console.log('LF', test.info().project.name, test.info().retry, 10, Date.now() % 1000000);
  await signIn(page);
  console.log('LF', test.info().project.name, test.info().retry, 11, Date.now() % 1000000);
  const sent = await answer(page, START);
  console.log('LF', test.info().project.name, test.info().retry, 12, Date.now() % 1000000);
  await page.goto(`${home}/today`);
  console.log('LF', test.info().project.name, test.info().retry, 13, Date.now() % 1000000);
  await box(/Walk a mile/).click();
  console.log('LF', test.info().project.name, test.info().retry, 14, Date.now() % 1000000);
  await expect(page.getByText('No connection. Check your internet and try again.')).toBeVisible();
  expect([...early, ...sent], 'nothing has got through yet').toEqual([]);
  console.log('LF', test.info().project.name, test.info().retry, 15, Date.now() % 1000000);
  await backAgain(page);
  console.log('LF', test.info().project.name, test.info().retry, 16, Date.now() % 1000000);
  await expect.poll(() => sent.map((tick) => tick.p_task)).toContain('late-one');
  console.log('LF', test.info().project.name, test.info().retry, 17, Date.now() % 1000000);
  if (!(await yes.isVisible())) await box(/Walk a mile/).click();
  console.log('LF', test.info().project.name, test.info().retry, 18, Date.now() % 1000000);
  await yes.click();
  console.log('LF', test.info().project.name, test.info().retry, 19, Date.now() % 1000000);
  await expect.poll(() => sent.map((tick) => tick.p_task)).toContain('late-two');
  // The same tick may be asked about twice, but always as the same one, so it counts once.
  expect(new Set(sent.map((tick) => `${tick.p_task} ${tick.p_mutation}`)).size).toBe(2);
  console.log('LF', test.info().project.name, test.info().retry, 20, Date.now() % 1000000);
  await context.close();
});
