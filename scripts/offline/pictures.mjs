import { createRequire } from 'node:module';
import fs from 'node:fs';
import { makeServer, session, space, user } from './server.mjs';
const { chromium } = createRequire(import.meta.url)('@playwright/test');
const BASE = process.env.BASE ?? 'http://localhost:4181';
const out = process.env.OUT; fs.mkdirSync(out, { recursive: true });
const only = process.env.ONLY?.split(',');
const T1 = Date.parse('2026-12-22T08:40:00Z'), T2 = Date.parse('2026-12-22T15:00:00Z'), NEXT = Date.parse('2026-12-23T06:15:00Z');
const DAY = '2026-12-22';
const tick = (id, taskId, at, more = {}) => ({ kind: 'tick', id, taskId, done: true, spaceId: space.id, day: DAY, madeAt: at, attempts: 0, ...more });
const entry = (id, day, at) => ({ kind: 'entry', id, spaceId: space.id, day, madeAt: at, attempts: 0, entry: {} });
const three = [tick('w1', 't1', T2 - 3600e3), tick('w2', 't2', T2 - 1800e3), entry('w3', DAY, T2 - 600e3)];
const no = [{ send: tick('r1', 't3', T1 - 40 * 3600e3, { day: '2026-12-21' }), reason: 'day_locked', refusedAt: T2 }, { send: entry('r2', '2026-12-05', T1 - 17 * 86400e3), reason: 'too_old', refusedAt: T2 }];
const states = {
  '1-today-offline': { go: '/today' },
  '2-today-waiting': { go: '/today', box: { waiting: three } },
  '3-today-not-saved': { go: '/today', box: { waiting: three, refused: no } },
  '4-what-wasnt-saved': { go: '/today', box: { waiting: three.slice(0, 1), refused: no }, press: 'See why' },
  '5-not-kept-on-phone': { go: '/today', box: { waiting: [three[0], { ...three[1], inMemory: true }] } },
  '6-next-morning': { go: '/today', at: NEXT, box: { waiting: three } },
  '7-is-this-yours': { go: '/today', box: { unclaimed: [{ id: 'u1', spaceId: space.id, day: '2026-12-20' }] }, press: 'Answer' },
  '8-profile-offline': { go: '/you', box: { waiting: three } },
  '9-sign-out-warning': { go: '/you', box: { waiting: three }, press: 'Sign out' },
  '10-sign-out-unfinished': { go: '/you', draft: true, press: 'Sign out' },
};
const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium' });
const seen = new Set();
for (const [w, h] of [[390, 844], [820, 1180], [1440, 900]]) for (const look of ['plain', 'dawn', 'dusk']) {
  const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, timezoneId: 'Africa/Lagos', locale: 'en-GB', reducedMotion: 'reduce', serviceWorkers: 'allow' });
  const srv = makeServer(DAY, () => T1); await ctx.route('https://trial.invalid/**', srv.handle);
  const p = await ctx.newPage();
  await p.clock.setFixedTime(T1);
  await p.goto(BASE + '/privacy');
  await p.evaluate(({ s, look }) => { localStorage.setItem('wmt-auth', JSON.stringify(s)); localStorage.setItem('wmt.look', look); }, { s: { ...session(60), expires_at: 1000 }, look });
  await p.goto(BASE + '/today');
  await p.getByRole('checkbox', { name: /Walk 6,000/ }).waitFor({ timeout: 20000 });
  await p.waitForFunction(() => navigator.serviceWorker.controller, null, { timeout: 30000 });
  await p.goto(BASE + '/you'); await p.waitForTimeout(1500);
  srv.mode = 'down'; await ctx.setOffline(true);
  for (const [name, st] of Object.entries(states)) {
    if (only && !only.some((o) => name.startsWith(`${o}-`))) continue;
    await p.evaluate(({ id, box }) => { const t = JSON.parse(localStorage.getItem('trial')); t[id] = { ...t[id], waiting: [], refused: [], unclaimed: [], ...box }; localStorage.setItem('trial', JSON.stringify(t)); const s = JSON.parse(localStorage.getItem('wmt-auth')); s.expires_at = 1000; localStorage.setItem('wmt-auth', JSON.stringify(s)); }, { id: user.id, box: st.box ?? {} });
    await p.evaluate(({ id, day, on }) => (on ? localStorage.setItem('wmt.journal-drafts.v2', JSON.stringify({ [id]: { day, reflection: 'x' } })) : localStorage.removeItem('wmt.journal-drafts.v2')), { id: user.id, day: DAY, on: !!st.draft });
    await p.waitForTimeout(1200);
    await p.clock.setFixedTime(st.at ?? T2);
    await p.goto(BASE + st.go);
    { const n = await p.evaluate((id) => (JSON.parse(localStorage.getItem('trial'))[id]?.waiting ?? []).length, user.id); if (n !== (st.box?.waiting ?? []).length) console.log('HARNESS: write lost', name, n); }
    await (st.go === '/today' ? p.getByRole('checkbox', { name: /Walk 6,000/ }) : p.getByRole('button', { name: 'Sign out', exact: true })).waitFor({ timeout: 15000 });
    if (st.press) { await p.getByRole('button', { name: st.press, exact: true }).click(); await p.getByRole('dialog').waitFor(); }
    if (!st.press) await p.evaluate(() => window.scrollTo(0, 0));
    await p.waitForTimeout(500);
    const wide = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    const words = await p.evaluate(() => document.body.innerText);
    if (wide > 0) console.log('SIDEWAYS', name, w, look, wide);
    if (/\bspaces?\b/i.test(words)) console.log('SAYS SPACE', name, words.match(/.{0,40}\bspaces?\b.{0,40}/i)[0]);
    await p.screenshot({ path: `${out}/${name}-${w}-${look}.png` }); seen.add(name);
  }
  await ctx.close();
}
await b.close(); console.log([...seen].length, 'states');
