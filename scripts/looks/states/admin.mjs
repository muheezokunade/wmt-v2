/**
 * Every admin page while really signed in, as an owner and as an admin, in Plain, Dawn and Dusk. LOCAL SUPABASE ONLY
 * (the runner's own, as e2e-local.yml starts it). It makes two made-up accounts, signs them in without an email, takes
 * the authenticator step with a key made for this run, fills the Space with e2e/setup-admin.sql, then looks. The
 * sessions and the key stay in this process's memory: never in a file, a picture or the log. Nothing here submits a
 * change, so every capture sees the same data.
 */
import { createHmac } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { expect } from '@playwright/test';
import { changedOnPurpose, plainOk } from '../changed-on-purpose.mjs';
import { axe, blind, diff, launch, open, origins, painted, report, save, shoot, sideways, widths } from './harness.mjs';

const { SUPABASE_URL: url, SUPABASE_ANON_KEY: anon, SUPABASE_SERVICE_KEY: service, DB_URL: db } = process.env;
if (!url || !anon || !service || !db) throw new Error('SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_KEY and DB_URL are needed');
for (const address of [url, db.replace(/^postgres(ql)?:/, 'http:')]) {
  if (!['127.0.0.1', 'localhost'].includes(new URL(address).hostname)) throw new Error('Local Supabase only.');
}
process.env.LOOKS_LOCAL_SUPABASE_URL = url;

const keyed = (key) => (key.startsWith('sb_') ? { apikey: key } : { apikey: key, Authorization: `Bearer ${key}` });
async function call(path, { method = 'POST', key = anon, token, body } = {}) {
  const response = await fetch(url + path, {
    method, headers: { ...keyed(key), ...(token ? { Authorization: `Bearer ${token}` } : {}), 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error(`${method} ${path.split('?')[0]}: HTTP ${response.status}`);
  return data;
}
function totp(secret) {
  const bits = [...secret.replace(/=+$/, '').toUpperCase()].map((c) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0')).join('');
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
  const hash = createHmac('sha1', Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2)))).update(counter).digest();
  return String((hash.readUInt32BE(hash[hash.length - 1] & 0xf) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}
const withExpiry = (session) => JSON.stringify({ ...session, expires_at: session.expires_at ?? Math.floor(Date.now() / 1000) + session.expires_in });
async function signIn(email) {
  const link = await call('/auth/v1/admin/generate_link', { key: service, body: { type: 'magiclink', email } });
  const first = await call('/auth/v1/verify', { body: { type: 'magiclink', token_hash: link.hashed_token ?? link.properties?.hashed_token } });
  const factor = await call('/auth/v1/factors', { token: first.access_token, body: { factor_type: 'totp', friendly_name: 'th-01' } });
  const challenge = await call(`/auth/v1/factors/${factor.id}/challenge`, { token: first.access_token, body: {} });
  const second = await call(`/auth/v1/factors/${factor.id}/verify`, { token: first.access_token, body: { challenge_id: challenge.id, code: totp(factor.totp.secret) } });
  return { first: withExpiry(first), both: withExpiry(second) };
}
const OWNER = 'qa-th01-owner@example.test';
const ADMIN = 'qa-th01-admin@example.test';
for (const email of [OWNER, ADMIN]) await call('/auth/v1/admin/users', { key: service, body: { email, email_confirm: true } }).catch(() => undefined); // Made already on a second run.
execFileSync('psql', [db, '-X', '-q', '-f', 'e2e/setup-admin.sql'], { stdio: ['ignore', 'ignore', 'inherit'] });
const sessions = { owner: await signIn(OWNER), admin: await signIn(ADMIN) };

const press = (page, name) => page.getByRole('button', { name }).first().click();
const unfold = (page, text) => page.locator('details:not([open]) > summary', { hasText: text }).first().click();
/** The payment lists are behind Members | Payments; on a main without that switch they're already there. */
const paymentLists = async (page) => { const lists = page.getByRole('radio', { name: 'Payments' }); if (await lists.count()) await lists.click(); };
/** On a phone or tablet the voice note opens as a page of its own (#754); on a laptop, and on a main without it, it's there already. */
const openNote = async (page) => {
  const play = page.getByRole('button', { name: 'Play the voice note' });
  const item = page.locator('section button[class*="groupItem"]').filter({ hasText: /voice note/i }).first();
  await expect(play.or(item).first()).toBeVisible();
  if (!(await play.isVisible())) await item.click();
  await expect(play).toBeVisible();
};
const tone = { '/link': { url: 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=' } };
/** New on #456 (A-03); these run once it is merged. */
const filters = ['All payments', 'Possible duplicates', 'Refunds', 'Disputes', 'Pending or failed'];

const states = [
  ['Members', '/admin/members', async (page) => { await expect(page.getByText('Halimah').first()).toBeVisible(); }],
  ['Members, one open', '/admin/members', (page) => press(page, /Halimah/)],
  ['Members, long name open', '/admin/members', (page) => press(page, /Abdulrahmaniyyah/)],
  ['Members, no match', '/admin/members', (page) => page.getByLabel('Search members').first().fill('zzz')],
  ['Families', '/admin/families', async (page) => { await expect(page.getByRole('heading', { name: 'TH01 Ihsan' })).toBeVisible(); }],
  ['Missed days, to confirm', '/admin/missed-days', async (page) => { await openNote(page); }],
  ['Missed days, note playing', '/admin/missed-days', async (page) => { await openNote(page); await press(page, 'Play the voice note'); await expect(page.getByRole('button', { name: 'Pause the voice note' })).toBeVisible(); }],
  ['Missed days, overdue', '/admin/missed-days', (page) => press(page, /^Overdue/)],
  ['Missed days, all', '/admin/missed-days', (page) => press(page, /^All/)],
  ['Missed days, donations', '/admin/missed-days', (page) => press(page, /^Donations/)],
  ['Free days', '/admin/free-days', async (page) => { await expect(page.getByText('Eid al-Fitr').first()).toBeVisible(); }],
  ['Free days, remove asked', '/admin/free-days', (page) => page.getByRole('button', { name: /remove/i }).first().focus()],
  ['Extensions', '/admin/extensions', async (page) => { await expect(page.getByText('My salary comes in on Friday').first()).toBeVisible(); }],
  ['Extensions, as an admin', '/admin/extensions', async (page) => { await expect(page.getByText('My salary comes in on Friday').first()).toBeVisible(); }, 'admin'],
  ['Problems', '/admin/problems', async (page) => { await expect(page.getByText('I ticked Fajr').first()).toBeVisible(); }],
  ['Problems, handled', '/admin/problems', (page) => press(page, /^Handled/)],
  ['Payments, with the nightly check', '/admin/payments', async (page) => { await expect(page.getByText(/3 to look at\.|^To sort out/)).toBeVisible(); }],
  ['Payments, a member open with refund and mark paid', '/admin/payments', async (page) => { await press(page, /Halimah/); await unfold(page, 'Mark membership paid'); await unfold(page, 'Refund payment'); }],
  ['Payments, early-exit fee', '/admin/payments', async (page) => { await press(page, /Yusuf/); await unfold(page, 'Record fee collected'); await unfold(page, 'Waive fee'); }],
  // OWNER-ONLY (800000): payments are the owner's; an admin is told so. The page as it opens, so main's picture is taken the same way.
  ['Payments, as an admin', '/admin/payments', async (page) => { await page.waitForTimeout(500); }, 'admin'],
  ['Payments, no match', '/admin/payments', (page) => page.getByLabel('Find a member', { exact: true }).fill('zzz')],
  ['Payments, CSV downloaded', '/admin/payments', async (page) => {
    const [file] = await Promise.all([page.waitForEvent('download'), press(page, 'Download CSV')]);
    const csv = await readFile(await file.path(), 'utf8');
    if (!/^﻿?"Record","Member"/.test(csv) || !csv.includes('"th01-first"')) throw new Error('The CSV is missing its header or a payment');
  }],
  ...filters.map((name) => [`Payments, ${name}`, '/admin/payments', async (page) => { await paymentLists(page); await press(page, new RegExp('^' + name)); }]),
  ['Second step, code asked', '/admin/members', async (page) => { await expect(page.getByLabel(/code/i).first()).toBeVisible(); }, 'first'],
];

const now = new Date();
const only = new RegExp(process.env.LOOKS_ROUTE_FILTER ?? '');
const browser = await launch();
const rows = [];
async function state(name, pathname, steps, who, width) {
  const session = who === 'first' ? sessions.owner.first : sessions[who].both;
  const file = `${width}-admin-${name}`.replace(/[^a-z0-9]+/gi, '-').toLowerCase();
  const capture = async (origin, look, read) => {
    const { ctx, page, errors } = await open(browser, { origin, pathname, look, width, session, now, api: tone, context: { acceptDownloads: true } });
    try {
      if (new URL(page.url()).pathname !== pathname) throw new Error('sent to ' + new URL(page.url()).pathname);
      if (who !== 'first') await expect(page.getByRole('heading', { name: 'Two-step sign-in' })).toHaveCount(0);
      await steps(page);
      await page.waitForTimeout(300);
      await page.mouse.move(0, 0);
      await page.evaluate(() => { document.activeElement?.blur?.(); window.scrollTo(0, 0); });
      const image = await shoot(page);
      const low = [];
      let texts = 0;
      const marks = read ? await axe(page) : [];
      if (read) {
        const height = await page.evaluate(() => document.documentElement.scrollHeight);
        for (let y = 0; y < height; y += 600) { await page.evaluate((top) => window.scrollTo(0, top), y); const ink = await painted(page); texts += ink.read; low.push(...ink.low); }
      }
      return { image, errors, texts, axe: marks, low: [...new Set(low)], over: await sideways(page), shown: await page.locator('html').getAttribute('data-look') };
    } finally { await ctx.close(); }
  };
  let main;
  try { main = await capture(origins.main, 'plain', true); } catch (error) { rows.push({ state: name, width, look: 'main', problems: ['could not reach: ' + error.message.split('\n')[0]] }); return; }
  await save(file + '-main', main.image);
  let before = main.texts; // how much text there is to read; a Plain changed on purpose is the new measure
  for (const [look, origin, choice] of [['plain (off)', origins.off, 'dusk'], ['plain', origins.on, 'plain'], ['dawn', origins.on, 'dawn'], ['dusk', origins.on, 'dusk']]) {
    const problems = [];
    try {
      const got = await capture(origin, choice, true);
      await save(`${file}-${look === 'plain (off)' ? 'off' : look}`, got.image);
      if (got.shown !== (look.startsWith('plain') ? 'plain' : look)) problems.push('showed ' + got.shown);
      if (look.startsWith('plain')) {
        const changed = await diff(main.image, got.image);
        if (changedOnPurpose('admin', name, undefined, undefined, width)) {
          if (!plainOk(changed.changed, true)) problems.push('listed as changed on purpose, but identical to main');
          before = got.texts;
          problems.push(...got.low.map((l) => 'painted contrast ' + l), ...blind(got.texts));
        } else if (changed.changed) problems.push(`not identical to main: ${changed.changed} pixels, ${changed.note}; main against itself ${(await diff(main.image, (await capture(origins.main, 'plain', false)).image)).changed}`);
      } else problems.push(...got.low.map((l) => 'painted contrast ' + l), ...blind(got.texts, before));
      problems.push(...got.axe.map((a) => 'axe ' + a), ...got.errors.filter((e) => !main.errors.includes(e)).map((e) => 'page error ' + e));
      if (got.over > main.over) problems.push(`${got.over}px wider than the screen (main ${main.over})`);
    } catch (error) { problems.push('could not reach: ' + error.message.split('\n')[0]); }
    rows.push({ state: name, width, look, problems });
  }
}
const jobs = widths().flatMap((width) => states.filter(([name]) => only.test(name)).map(([name, pathname, steps, who = 'owner']) => () => state(name, pathname, steps, who, width)));
await Promise.all(Array.from({ length: 3 }, async () => { for (let job = jobs.shift(); job; job = jobs.shift()) await job(); }));
await browser.close();
await report('admin', rows);
