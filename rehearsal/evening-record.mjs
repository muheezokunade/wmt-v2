// EVENING: what the app itself asks the database for when a member opens the event page and Today, recorded once in a
// real browser (Chromium, 390), so the evening's load makes the same calls. Local stack only. Writes
// rehearsal/.evening/calls.json: method, path and body, with the member's own id as {user}. No token is written.
import { readFileSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const { SUPABASE_URL: api, PREVIEW_URL: origin } = process.env;
for (const u of [api, origin]) if (!u || !/(127\.0\.0\.1|localhost)/.test(u)) throw new Error('Local stack only');
const { members } = JSON.parse(readFileSync('rehearsal/.evening/people.json', 'utf8'));
const m = members.find((x) => x.session);
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
await page.addInitScript(([s, until]) => { localStorage.setItem('wmt.remember_until', until); localStorage.setItem('wmt-auth', s); },
  [JSON.stringify(m.session), String(Date.now() + 86_400_000)]);
const calls = { event: [], today: [] };
let into = 'event';
page.on('request', (r) => {
  if (!r.url().startsWith(api) || r.method() === 'OPTIONS' || r.url().includes('/auth/v1/')) return;
  const u = new URL(r.url());
  calls[into].push({ method: r.method(), path: (u.pathname + u.search).replaceAll(m.id, '{user}'), body: (r.postData() ?? '').replaceAll(m.id, '{user}') });
});
await page.goto(`${origin}/events/goal-setting-night-2027`);
await page.waitForLoadState('networkidle');
into = 'today';
await page.goto(`${origin}/today`);
await page.getByRole('heading', { level: 1 }).first().waitFor({ timeout: 30_000 });
await page.waitForLoadState('networkidle');
await browser.close();
writeFileSync('rehearsal/.evening/calls.json', JSON.stringify(calls, null, 1));
console.log(`Event page: ${calls.event.length} calls; Today: ${calls.today.length} calls`);
for (const [k, list] of Object.entries(calls)) console.log(`${k}: ${list.map((c) => c.method + ' ' + c.path.split('?')[0].replace('/rest/v1/', '')).join(', ')}`);
