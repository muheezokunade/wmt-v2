// OFFLINE-1: the whole app with the switch on, in a real browser: Today and Close your day on the phone's store.
// Made-up members; every answer of the server is given here, and nothing leaves this machine.
//   node scripts/offline/app.mjs     (CHROMIUM_PATH: a browser of your own)
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

process.env.VITE_OFFLINE = 'true';
process.env.VITE_SUPABASE_URL = 'http://127.0.0.1:9';
process.env.VITE_SUPABASE_ANON_KEY = 'public';
const { createServer } = await import('vite');
const { chromium } = createRequire(import.meta.url)('playwright');

const vite = await createServer({ root: fileURLToPath(new URL('../..', import.meta.url)), logLevel: 'error', cacheDir: join(tmpdir(), 'wmt-offline-app-vite'), server: { port: 0, host: '127.0.0.1', hmr: false, watch: null } });
await vite.listen();
const base = `http://127.0.0.1:${vite.httpServer.address().port}`;
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });

const SPACE = { id: 'a4000000-0000-4000-8000-0000000000a1', slug: 'wmt', name: 'We Move Tomorrow' };
const AMINA = 'a4000000-0000-4000-8000-0000000000e1';
const MARYAM = 'a4000000-0000-4000-8000-0000000000e2';
const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lagos' }).format(new Date());
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET, POST, HEAD, OPTIONS' };
const who = (req) => JSON.parse(Buffer.from((req.headers().authorization ?? '').split('.')[1] ?? '', 'base64url').toString() || '{}').sub;

async function phone() {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const it = { context, connected: true, ticks: [], entries: [], done: new Map(), errors: [] };
  await context.route('**/auth/v1/**', (route) => (it.connected ? route.fulfill({ status: 200, json: {}, headers: cors }) : route.abort()));
  await context.route('**/rest/v1/**', async (route) => {
    const req = route.request();
    if (!it.connected) return route.abort();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const name = new URL(req.url()).pathname.split('/').pop();
    const me = who(req);
    let value = req.headers().accept?.includes('object+json') ? null : [];
    if (name === 'memberships') value = [{ role: 'member', space: SPACE }];
    if (name === 'onboarding') value = { step: 6, focus: [], blockers: [], completed_at: '2026-01-04T08:00:00Z' };
    if (name === 'today_start') return route.fulfill({ status: 404, json: { message: 'no', code: 'PGRST202' }, headers: cors });
    if (name === 'my_day') value = {
      day, now: new Date().toISOString(), lock_at: new Date(Date.now() + 36e5).toISOString(), time_zone: 'Africa/Lagos', standard_pct: 80,
      tasks: ['Read a page', 'Call Mum', 'Walk'].map((title, i) => ({ id: `t${i}`, title, anchor: 'evening', at_time: null, must: false, goal_id: 'g1', pillar: 'learning', done: it.done.get(`${me}:t${i}`) ?? false })),
      result: null, yesterday: null, stats: { coins: 0, xp: 0, streak: 0, best_streak: 0 }, week: { on_track: 0, closed: 0 }, family: null, has_goals: true, plan_month: null,
    };
    if (name === 'set_task_done') {
      const b = req.postDataJSON();
      it.ticks.push({ by: me, task: b.p_task, done: b.p_done, id: b.p_mutation });
      it.done.set(`${me}:${b.p_task}`, b.p_done);
      value = { day };
    }
    if (name === 'save_journal_entry') {
      it.entries.push({ by: me, ...req.postDataJSON().p });
      value = 3;
    }
    return route.fulfill({ status: 200, json: value, headers: cors });
  });
  it.tab = async () => {
    const page = await context.newPage();
    page.on('pageerror', (e) => it.errors.push(e.message));
    return page;
  };
  it.signIn = async (page, id, stay = true) => {
    const expires = Math.floor(Date.now() / 1000) + 3600;
    const part = (v) => Buffer.from(JSON.stringify(v)).toString('base64url');
    const jwt = [part({ alg: 'HS256', typ: 'JWT' }), part({ sub: id, exp: expires, role: 'authenticated' }), 'test'].join('.');
    await page.goto(`${base}/signin`);
    await page.evaluate(({ stay, session }) => {
      if (!stay) sessionStorage.setItem('wmt.session_only', '1');
      (stay ? localStorage : sessionStorage).setItem('wmt-auth', session);
    }, { stay, session: JSON.stringify({ access_token: jwt, refresh_token: 'synthetic', expires_at: expires, token_type: 'bearer', user: { id, email: 'member@example.test', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {} } }) });
  };
  it.back = async (page) => {
    it.connected = true;
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
  };
  return it;
}
const box = (page, title) => page.getByRole('checkbox', { name: new RegExp(title) });
// Ticked actions fold into one line ("2 done"): it's opened first.
const checked = (page, title, yes = 'true') => page.waitForFunction(([t, y]) => { [...document.querySelectorAll('button[aria-expanded=false]')].find((b) => /^\s*\d+ done/.test(b.textContent))?.click(); return [...document.querySelectorAll('[role=checkbox]')].some((b) => (b.getAttribute('aria-label') ?? b.textContent).includes(t) && b.getAttribute('aria-checked') === y); }, [title, yes], { timeout: 15000 });
const today = async (page) => { await page.goto(`${base}/today`); await box(page, 'Read a page').or(page.getByRole('button', { name: /^\d+ done/ })).first().waitFor(); };
const tap = async (page, title) => {
  const line = page.getByRole('button', { name: /^\d+ done/, expanded: false });
  await box(page, title).or(line).first().waitFor();
  if (!await box(page, title).count()) await line.click();
  await box(page, title).click(); await page.getByRole('button', { name: /^Yes/ }).click();
};
const until = async (what, test) => {
  for (let i = 0; i < 400; i += 1) {
    if (await test()) return;
    await new Promise((r) => setTimeout(r, 25));
  }
  assert.fail(`never happened: ${what}`);
};
/** All this browser keeps: its databases, localStorage and sessionStorage. */
const kept = (page) => page.evaluate(async () => {
  const rows = [];
  for (const { name } of await indexedDB.databases()) {
    const db = await new Promise((r) => { const q = indexedDB.open(name); q.onsuccess = () => r(q.result); });
    for (const t of db.objectStoreNames) rows.push(await new Promise((r) => { const q = db.transaction(t).objectStore(t).getAll(); q.onsuccess = () => r(q.result); }));
    db.close();
  }
  return JSON.stringify([rows, { ...localStorage }, { ...sessionStorage }]);
});
const checks = {
  async 'ticks with no connection stay through a reload, then go once each, in order, with two tabs open'() {
    const it = await phone();
    const [one, two] = [await it.tab(), await it.tab()];
    await it.signIn(one, AMINA);
    await today(one);
    await today(two);
    it.connected = false;
    await tap(one, 'Read a page');
    await checked(one, 'Read a page');
    await checked(two, 'Read a page'); // the other tab hears of it
    await tap(one, 'Call Mum');
    await checked(one, 'Call Mum');
    await until('both are on the phone', async () => /t0/.test(await kept(one)) && /t1/.test(await kept(one)));
    assert.equal(it.ticks.length, 0);
    it.connected = true;
    // Reloaded with the reads working but the ticks not getting through.
    await it.context.route('**/rpc/set_task_done', (route) => route.abort());
    await today(one);
    await checked(one, 'Read a page');
    await checked(one, 'Call Mum');
    assert.equal(await one.getByText('Not saved', { exact: true }).count(), 0);
    await it.context.unroute('**/rpc/set_task_done');
    await Promise.all([it.back(one), it.back(two)]);
    await until('both arrive', () => it.ticks.length >= 2);
    await one.waitForTimeout(1500);
    assert.deepEqual(it.ticks.map((t) => [t.by, t.task, t.done]), [[AMINA, 't0', true], [AMINA, 't1', true]]);
    await checked(one, 'Read a page');
    await checked(two, 'Call Mum');
    return it;
  },
  async 'the page goes in the very moment of the tap: the tick is still there, and goes once'() {
    const it = await phone();
    const page = await it.tab();
    await it.signIn(page, AMINA);
    await it.context.route('**/rpc/set_task_done', (route) => route.abort());
    await today(page);
    for (const title of ['Read a page', 'Call Mum', 'Walk']) {
      await box(page, title).click();
      const yes = page.getByRole('button', { name: /^Yes/ });
      await yes.waitFor();
      await Promise.all([page.waitForEvent('load'), yes.evaluate((button) => {
        button.click();
        // As if the page were gone already: nothing from after the tap itself reaches the phone.
        Storage.prototype.setItem = () => {};
        for (const write of ['put', 'add']) IDBObjectStore.prototype[write] = () => { throw new Error('gone'); };
        location.reload();
      })]);
      await checked(page, title);
    }
    await it.context.unroute('**/rpc/set_task_done');
    await it.back(page);
    await until('all three arrive', () => it.ticks.length >= 3);
    await page.waitForTimeout(1000);
    assert.deepEqual(it.ticks.map((t) => [t.task, t.done]), [['t0', true], ['t1', true], ['t2', true]]);
    return it;
  },
  async 'quick taps on one action: the last one is what the server and the screen have'() {
    const it = await phone();
    const page = await it.tab();
    await it.signIn(page, AMINA);
    await today(page);
    for (let i = 0; i < 5; i += 1) await tap(page, 'Walk');
    await until('all arrive', () => it.ticks.length === 5);
    await page.waitForTimeout(800);
    assert.deepEqual(it.ticks.map((t) => t.done), [true, false, true, false, true]);
    assert.equal(new Set(it.ticks.map((t) => t.id)).size, 5);
    await checked(page, 'Walk');
    return it;
  },
  async 'what the version before left in its queues moves over and goes once'() {
    const it = await phone();
    const page = await it.tab();
    await it.signIn(page, AMINA);
    await page.evaluate(({ me, day, space }) => {
      localStorage.setItem('wmt.pending-ticks.v1', JSON.stringify([{ id: 'a4000000-0000-4000-8000-00000000a0a0', userId: me, taskId: 't2', day, done: true, tickedAt: new Date().toISOString() }]));
      localStorage.setItem('wmt.pending-journal.v1', JSON.stringify([{ space_id: space, day, client_id: 'a4000000-0000-4000-8000-00000000b0b0', mood: 3, gratitude: 'from before', reflection: '', prompt: '', share_with: [], user_id: me }]));
    }, { me: AMINA, day, space: SPACE.id });
    await today(page);
    await until('both arrive', () => it.ticks.length && it.entries.length);
    await checked(page, 'Walk');
    await page.waitForTimeout(4000);
    assert.equal(it.ticks.length, 1);
    assert.deepEqual(it.entries.map((e) => [e.by, e.gratitude, 'user_id' in e]), [[AMINA, 'from before', false]]);
    assert.equal(await page.evaluate(() => localStorage.getItem('wmt.pending-journal.v1') ?? localStorage.getItem('wmt.pending-ticks.v1')), null);
    return it;
  },
  async 'Close your day with no connection: kept on the phone, sent when it is back, and the next member sees none of it'() {
    const it = await phone();
    const page = await it.tab();
    await it.signIn(page, AMINA);
    await page.goto(`${base}/today/close`);
    await page.getByRole('textbox').first().fill('Only Amina’s words');
    it.connected = false;
    await page.getByRole('button', { name: 'Close my day' }).click();
    await page.getByText(/Saved on this phone/).waitFor();
    // Someone else signs in on the same phone.
    it.connected = true;
    await it.signIn(page, MARYAM);
    await page.goto(`${base}/today/close`);
    await page.getByRole('button', { name: 'Close my day' }).waitFor();
    await page.waitForTimeout(1000);
    assert.ok(!(await page.locator('body').innerText()).includes('Amina') && !(await page.getByRole('textbox').first().inputValue()));
    assert.equal(it.entries.length, 0);
    await it.signIn(page, AMINA);
    await today(page);
    await until('hers goes when she is back', () => it.entries.length === 1);
    assert.deepEqual([it.entries[0].by, it.entries[0].gratitude], [AMINA, 'Only Amina’s words']);
    return it;
  },
  async 'a phone marked as shared: an unsent entry is nowhere on it, the member is told, and it goes from the open app'() {
    const it = await phone();
    const page = await it.tab();
    await it.signIn(page, AMINA, false);
    await page.goto(`${base}/today/close`);
    await page.getByText(/this phone doesn’t keep what you type/).waitFor();
    await page.getByRole('textbox').first().fill('Words for nobody else');
    assert.ok(!(await kept(page)).includes('Words for nobody else'), 'not while typing either');
    it.connected = false;
    await page.getByRole('button', { name: 'Close my day' }).click();
    await page.getByText(/not saved on this phone/).waitFor();
    await page.waitForTimeout(500);
    assert.ok(!(await kept(page)).includes('Words for nobody else'));
    await page.getByRole('link', { name: 'Back to Today' }).click();
    await it.back(page);
    await until('it goes', () => it.entries.length === 1);
    assert.ok(!(await kept(page)).includes('Words for nobody else'));
    return it;
  },
  async 'signing out with an entry and a tick still waiting: each goes once, before the sign-in ends'() {
    const it = await phone();
    const page = await it.tab();
    await it.signIn(page, AMINA);
    await today(page);
    it.connected = false;
    await tap(page, 'Walk');
    await checked(page, 'Walk');
    await page.evaluate(() => { history.pushState({}, '', '/today/close'); dispatchEvent(new PopStateEvent('popstate')); });
    await page.getByRole('textbox').first().fill('Before I go');
    await page.getByRole('button', { name: 'Close my day' }).click();
    await page.getByText(/Saved on this phone/).waitFor();
    it.connected = true;
    await page.evaluate(() => { history.pushState({}, '', '/you'); dispatchEvent(new PopStateEvent('popstate')); });
    await page.getByRole('button', { name: 'Sign out', exact: true }).click();
    await page.waitForURL(/signin/);
    await page.waitForTimeout(1000);
    assert.deepEqual(it.ticks.map((t) => [t.by, t.task]), [[AMINA, 't2']]);
    assert.deepEqual(it.entries.map((e) => [e.by, e.gratitude]), [[AMINA, 'Before I go']]);
    return it;
  },
};
let bad = 0;
for (const [name, check] of Object.entries(checks)) {
  try {
    const it = await check();
    assert.deepEqual(it.errors, []);
    await it.context.close();
    console.log(`ok   ${name}`);
  } catch (error) {
    bad += 1;
    console.log(`FAIL ${name}\n     ${String(error.message ?? error).split('\n').slice(0, 12).join('\n     ')}`);
  }
}
await browser.close();
await vite.close();
process.exit(bad ? 1 : 0);
