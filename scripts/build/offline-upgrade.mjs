#!/usr/bin/env node
// OFFLINE-SIZE (Reviewer, #830 26 Dec 02:56), the second test: a member's phone that stores the old version loses
// nothing but admin and website files when the new version installs. Serves the old build, lets its service worker
// store everything, switches the same address to the new build, lets the new worker take over, compares the phone's
// stored files, then opens Goals (never opened) with no connection. A made-up member; every answer given here.
// Usage (two builds of the same source made with --manifest, e.g. main's and this branch's):
//   node scripts/build/offline-upgrade.mjs <old dist> <new dist>
import { chromium } from '@playwright/test';
import { createServer } from 'node:http';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';

const [OLD, NEW] = process.argv.slice(2);
if (!OLD || !NEW) throw new Error('Give the old and the new build folders');
const types = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.ico': 'image/x-icon' };
let root = OLD;
const server = createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  let file = join(root, decodeURIComponent(url.pathname));
  if (!existsSync(file) || statSync(file).isDirectory()) file = extname(url.pathname) ? null : join(root, 'index.html');
  if (!file) { res.statusCode = 404; res.end(); return; }
  res.setHeader('content-type', types[extname(file)] ?? 'application/octet-stream');
  res.setHeader('cache-control', 'no-cache');
  res.end(readFileSync(file));
}).listen(0);
const BASE = `http://localhost:${server.address().port}`;
const ME = { id: 'a5000000-0000-4000-8000-0000000000e3', name: 'Amina' };
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET, POST, OPTIONS' };
const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lagos' }).format(new Date());
const b = await chromium.launch();
const context = await b.newContext({ viewport: { width: 390, height: 844 } });
await context.route('**/auth/v1/**', (r) => r.fulfill({ status: 200, json: {}, headers: cors }));
await context.route('**/rest/v1/**', (route) => {
  const req = route.request();
  if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
  const at = new URL(req.url()).pathname;
  let value = at.includes('/rpc/') || req.headers().accept?.includes('object+json') ? null : [];
  if (at.endsWith('/memberships')) value = [{ role: 'member', space: { id: 'a5000000-0000-4000-8000-0000000000a1', slug: 'wmt', name: 'We Move Tomorrow' } }];
  if (at.endsWith('/onboarding')) value = { step: 6, focus: [], blockers: [], completed_at: '2026-01-04T08:00:00Z' };
  if (at.endsWith('/profiles') && value === null) value = { id: ME.id, first_name: ME.name, gender: 'sister', time_zone: 'Africa/Lagos', created_at: '2026-03-01T08:00:00Z' };
  if (at.endsWith('/my_day')) value = { day, now: new Date().toISOString(), lock_at: `${day}T22:00:00Z`, time_zone: 'Africa/Lagos', standard_pct: 80,
    tasks: ['Read a page', 'Walk 6,000 steps'].map((title, i) => ({ id: `t${i}`, title, anchor: 'evening', at_time: null, must: false, goal_id: 'g1', pillar: 'learning', done: false })),
    result: null, yesterday: null, stats: { coins: 42, xp: 2860, streak: 12, best_streak: 20 }, week: { on_track: 0, closed: 0 }, family: null, has_goals: true, plan_month: null };
  return route.fulfill({ status: 200, json: value, headers: cors });
});
const page = await context.newPage();
const expires = Math.floor(Date.now() / 1000) + 3600;
const part = (v) => Buffer.from(JSON.stringify(v)).toString('base64url');
const jwt = [part({ alg: 'HS256', typ: 'JWT' }), part({ sub: ME.id, exp: expires, role: 'authenticated' }), 'test'].join('.');
await page.goto(BASE + '/signin');
await page.evaluate((s) => localStorage.setItem('wmt-auth', s), JSON.stringify({ access_token: jwt, refresh_token: 'synthetic', expires_at: expires, token_type: 'bearer',
  user: { id: ME.id, email: 'amina@example.test', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {} } }));
await page.goto(BASE + '/today');
await page.getByRole('checkbox').first().waitFor();
const cached = () => page.evaluate(async () => {
  const name = (await caches.keys()).find((n) => n.includes('precache'));
  return name ? (await (await caches.open(name)).keys()).map((r) => new URL(r.url).pathname.slice(1)) : [];
});
const settle = async (min) => { for (let i = 0; i < 60; i++) { const c = await cached(); if (c.length >= min) { await page.waitForTimeout(1500); return cached(); } await page.waitForTimeout(500); } return cached(); };
await page.evaluate(async () => { await navigator.serviceWorker.ready; });
const swUrls = (dir) => [...readFileSync(dir + '/sw.js', 'utf8').matchAll(/url:"([^"]+)"/g)].map((m) => m[1]);
const oldList = swUrls(OLD), newList = swUrls(NEW);
const before = await settle(oldList.length);
console.log('old version: stored', before.length, 'of', oldList.length);
root = NEW;
await page.evaluate(async () => { const reg = await navigator.serviceWorker.getRegistration(); await reg.update(); });
let after = [];
for (let i = 0; i < 60; i++) { after = await cached(); if (after.length === newList.length && after.every((u) => newList.includes(u.split('?')[0]))) break; await page.waitForTimeout(500); }
const strip = (u) => u.split('?')[0];
const removed = before.map(strip).filter((u) => !after.map(strip).includes(u));
const leftOut = oldList.filter((u) => !newList.includes(u));
console.log('new version: stored', after.length, 'of', newList.length);
const onlyAway = removed.every((u) => leftOut.includes(u));
const kept = before.map(strip).filter((u) => !leftOut.includes(u)).every((u) => after.map(strip).includes(u));
console.log('removed from the phone:', removed.length, '; all of them files the new version leaves out:', onlyAway);
console.log('every other file of the old version still stored:', kept);
await context.setOffline(true);
await page.evaluate(() => { history.pushState({}, '', '/goals'); dispatchEvent(new PopStateEvent('popstate')); });
await page.waitForTimeout(2500);
const heading = (await page.locator('h1').first().innerText().catch(() => '')).trim();
console.log('offline, Goals (never opened):', heading || 'no heading');
await b.close();
server.close();
if (!onlyAway || !kept || heading !== 'Goals') process.exit(1);
