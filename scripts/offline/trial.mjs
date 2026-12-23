import { createRequire } from 'node:module';
import { makeServer, session, space, user } from './server.mjs';
const { chromium } = createRequire(import.meta.url)('@playwright/test');
const BASE = process.env.BASE ?? 'http://localhost:4181';
const out = process.env.OUT ?? '/tmp/offline-shots/'; (await import('node:fs')).mkdirSync(out, { recursive: true });
let bad = 0; const ok = (name, pass, more = '') => { if (!pass) bad++; console.log(pass ? 'PASS' : 'FAIL', name, pass ? '' : more); };
/** A phone that opened Today once, connected, with its files stored. */
async function phone(shared = false) {
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium' });
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, timezoneId: 'Africa/Lagos', locale: 'en-GB', serviceWorkers: 'allow' });
  const srv = makeServer(); await ctx.route('https://trial.invalid/**', srv.handle);
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(String(e)));
  await p.goto(BASE + '/privacy'); // same origin, no app sign-in yet
  await p.evaluate(({ s, shared }) => { if (shared) sessionStorage.setItem('wmt.session_only', '1'); (shared ? sessionStorage : localStorage).setItem('wmt-auth', JSON.stringify(s)); }, { s: session(30), shared });
  await p.goto(BASE + '/today');
  await p.getByRole('checkbox', { name: /Read a page/ }).waitFor({ timeout: 20000 });
  // The app's files are stored. Not an async check here: a promise counts as true, so it never waits.
  await p.waitForFunction(() => navigator.serviceWorker.controller, null, { timeout: 30000 });
  await p.waitForTimeout(2500);
  const cut = async (mode) => { srv.mode = mode; await ctx.setOffline(mode === 'down'); };
  const expire = () => p.evaluate(() => { for (const st of [localStorage, sessionStorage]) { const s = JSON.parse(st.getItem('wmt-auth') ?? 'null'); if (s) { s.expires_at = 1000; st.setItem('wmt-auth', JSON.stringify(s)); } } });
  return { ctx, p, srv, cut, expire, errs };
}
/** Today is open: the action, or the line that ticked actions fold into, which is opened. */
const today = async (p, ms = 12000) => {
  const action = p.getByRole('checkbox', { name: /Read a page/ }); const line = p.getByRole('button', { name: /^\d+ done/ });
  if (!await action.or(line).first().waitFor({ timeout: ms }).then(() => true, () => false)) return false;
  if (!await action.count()) await line.click();
  return true;
};
/** Everything the phone keeps for this address, as one text: localStorage and every database. */
const kept = (p) => p.evaluate(async () => {
  const all = [JSON.stringify(Object.entries(localStorage))];
  for (const { name } of await indexedDB.databases()) {
    const db = await new Promise((res, rej) => { const r = indexedDB.open(name); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
    for (const table of db.objectStoreNames) all.push(name, JSON.stringify(await new Promise((res) => { const r = db.transaction(table).objectStore(table).getAll(); r.onsuccess = () => res(r.result); })));
    db.close();
  }
  return all.join('\n');
});
const text = (p) => p.evaluate(() => document.body.innerText.replace(/\s+/g, ' ').slice(0, 300));
const on = process.env.OFF !== '1';
/** Each is a phone of its own, so they run side by side. */
const jobs = [];

jobs.push(async () => { const { ctx, p, srv, cut, expire, errs } = await phone();
  await cut('down'); await expire();
  let t = Date.now(); await p.reload().catch((e) => console.log(e.message)); let up = await today(p);
  ok(`1 no connection, expired token: ${on ? 'Today opens' : 'Reconnecting, as now'} (${Date.now() - t} ms)`, up === on, await text(p));
  await p.screenshot({ path: out + 'offline.png' });
  if (on) {
    ok('2 the line', (await text(p)).includes('You’re offline. Last updated') || (await p.getByText(/You’re offline\. Last updated/).count()) === 1, await text(p));
    await p.getByRole('checkbox', { name: /Read a page/ }).click(); await p.getByRole('button', { name: /^Yes, Alhamdulillah$/ }).click();
    // The store has it 15 ms after the tap (about 100 on a slow phone), and Today shows it a moment after it opens.
    await p.waitForTimeout(300); await p.reload(); await today(p); await p.waitForTimeout(500); await today(p);
    ok('3 a tick made offline is still there after a reload', (await p.getByRole('checkbox', { name: /Read a page/ }).getAttribute('aria-checked')) === 'true');
    let loads = 0; p.on('load', () => loads++);
    await cut('up'); await p.waitForTimeout(3000);
    let sent = srv.ticks.length; for (let i = 0; i < 40 && !srv.ticks.length; i++) await p.waitForTimeout(500);
    const ids = new Set(srv.ticks.map((t) => t.p_mutation));
    ok(`4 back online: one change, no reload (${srv.ticks.length} sends, ${ids.size} id, ${loads} loads)`, srv.ticks.length === 1 && loads === 0, JSON.stringify(srv.ticks));
    await p.waitForTimeout(1500);
    ok('5 the line has gone', (await p.getByText(/offline|Last updated/).count()) === 0, await text(p));
    // Refused while away.
    await cut('down'); await expire(); await p.reload(); await today(p);
    srv.refresh = 'no'; await cut('up');
    await p.waitForURL(/signin/, { timeout: 90000 }).catch(() => {});
    ok('6 back online and refused: sign in', /signin/.test(p.url()), p.url());
    await cut('down'); await p.goto(BASE + '/today'); await p.waitForTimeout(6000);
    ok('7 after a refusal nothing opens offline', !(await today(p, 500)), await text(p));
    ok('8 and her copies are gone', !(await kept(p)).includes('Walk 6,000'));
  }
  ok('9 no page errors', !errs.length, errs.join('\n')); await ctx.browser().close(); });

jobs.push(async () => { // Refused while the last token still works, then no connection.
  const { ctx, p, srv, cut, expire } = await phone();
  srv.refresh = 'no';
  await p.evaluate(() => { const s = JSON.parse(localStorage.getItem('wmt-auth')); s.expires_at = Math.floor(Date.now() / 1000) + 60; localStorage.setItem('wmt-auth', JSON.stringify(s)); });
  srv.asked.length = 0; await p.reload(); await today(p); await p.waitForTimeout(2500);
  const saved = await p.evaluate(() => localStorage.getItem('wmt-auth') !== null);
  console.log('     (asked for a refresh:', srv.asked.some((a) => a.includes('auth/v1/token')), '· sign-in still saved:', saved, ')');
  await cut('down'); await expire(); await p.reload(); await p.waitForTimeout(6000);
  ok('10 refused while the last token still worked: never opens offline', saved && !(await today(p, 500)), await text(p)); await ctx.browser().close(); });

for (const [name, exp] of [['a token that still works', false], ['an expired token', true]]) jobs.push(async () => { const { ctx, p, cut, expire } = await phone();
  await cut('hang'); if (exp) await expire(); const t = Date.now(); await p.reload(); const up = await today(p, 15000);
  ok(`11 "connected" but nothing gets through, ${name}: ${on ? 'opens' : 'as now'} (${Date.now() - t} ms)`, up === on, await text(p)); await p.screenshot({ path: out + `hang-${exp}.png` }); await ctx.browser().close(); });

if (on) jobs.push(async () => { const { ctx, p, cut } = await phone(true);
  ok('12 shared device: nothing kept', !(await kept(p)).includes('Walk 6,000')); await ctx.browser().close(); });

if (on) jobs.push(async () => { const { ctx, p, cut } = await phone();
  ok('   (the copy is there before)', (await kept(p)).includes('Walk 6,000'));
  await cut('down'); await p.getByRole('checkbox', { name: /Walk 6,000/ }).click(); await p.getByRole('button', { name: /^Yes, Alhamdulillah$/ }).click(); await p.waitForTimeout(500);
  ok('   (and the tick is on the phone)', /"t1"/.test(await kept(p))); await p.goto(BASE + '/you'); await p.getByRole('button', { name: 'Sign out', exact: true }).click();
  const dlg = p.getByRole('dialog'); await dlg.waitFor({ timeout: 5000 }).catch(() => {});
  ok('13 signing out with unsent work warns, and names it', (await dlg.innerText().catch(() => '')).includes('Walk 6,000 steps'), await text(p));
  await p.screenshot({ path: out + 'signout.png' });
  await dlg.getByRole('button', { name: 'Stay signed in' }).click(); ok('14 staying keeps everything', /"t1"/.test(await kept(p)) && !/signin/.test(p.url()));
  await p.getByRole('button', { name: 'Sign out', exact: true }).click(); await dlg.getByRole('button', { name: /Sign out and lose it/ }).click();
  await p.waitForURL(/signin/, { timeout: 15000 }).catch(() => {}); await p.waitForTimeout(1000);
  const left = (await kept(p)).split('\n').filter((x) => /Walk|"t1"|0fa502|wmt\.space/.test(x));
  ok('15 signed out offline: nothing of hers is left', /signin/.test(p.url()) && !left.length, p.url() + ' ' + left.join(' | ').slice(0, 400)); await ctx.browser().close(); });
// ATONCE=1 runs them one after another.
const queue = [...jobs];
const line = async () => { for (let job; (job = queue.shift());) await job().catch((e) => ok('ran to the end', false, String(e).slice(0, 400))); };
await Promise.all(Array.from({ length: Number(process.env.ATONCE ?? 3) }, line));
console.log(bad ? `${bad} failed` : 'all passed');
process.exit(bad ? 1 : 0); // A browser left open by a failure would keep it running.
