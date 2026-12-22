#!/usr/bin/env node
// TODAY-FAST (#27, 22 Dec): how long until a member can tick on Today, on a mid phone over slow 4G.
//   390x844 at DPR 2, CPU 4x slower, 150 ms latency, 1.6 Mbps down, 0.75 Mbps up; p75 of 30 runs.
//   - cold: a fresh browser profile (nothing cached, signed in) opens /today;
//   - warm: the same profile opens /today again, once the service worker has installed.
// "Tickable" is the first action checkbox on the screen that isn't paused or locked, after a frame is
// painted. It also counts the API requests before that moment and in all.
//
//   node scripts/today-speed.mjs [--runs 30] <label>=<origin> [<label>=<origin> ...]
//
// Builds are measured in turn within each run, so a slow minute on the machine hits them all alike.
// Local or preview origins only, with a synthetic member's session (SESSION_FILE, default
// e2e/.auth/session.json). Prints timings and function names: no token and no member data.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const args = process.argv.slice(2);
const at = args.indexOf('--runs');
const RUNS = at >= 0 ? Number(args.splice(at, 2)[1]) : 30;
const targets = args.map((arg) => ({ label: arg.slice(0, arg.indexOf('=')), origin: arg.slice(arg.indexOf('=') + 1).replace(/\/$/, '') }));
const allowed = /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$|^https:\/\/[a-z0-9-]+\.wmt-v2\.pages\.dev$/;
if (!targets.length || !(RUNS > 0) || targets.some((t) => !t.label || !allowed.test(t.origin))) {
  throw new Error('Usage: today-speed.mjs [--runs 30] label=http://127.0.0.1:<port> | label=https://<preview>.wmt-v2.pages.dev ...');
}
const session = readFileSync(process.env.SESSION_FILE ?? 'e2e/.auth/session.json', 'utf8');
const TIMEOUT = 45_000;

async function phone(context) {
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', {
    offline: false, latency: 150, downloadThroughput: (1.6 * 1024 * 1024) / 8, uploadThroughput: (0.75 * 1024 * 1024) / 8,
  });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  return page;
}

async function open(page, origin) {
  const api = [];
  const onRequest = (request) => {
    const url = new URL(request.url());
    if (request.method() !== 'OPTIONS' && url.pathname.startsWith('/rest/v1/')) api.push({ name: url.pathname.slice(9), at: Date.now() });
  };
  page.on('request', onRequest);
  await page.goto(`${origin}/today`, { waitUntil: 'commit' });
  await page.waitForFunction(() => window.__tickable > 0, null, { timeout: TIMEOUT });
  const { ms, wall } = await page.evaluate(() => ({ ms: window.__tickable, wall: performance.timeOrigin + window.__tickable }));
  await page.waitForLoadState('networkidle', { timeout: TIMEOUT }).catch(() => undefined);
  page.off('request', onRequest);
  return { ms: Math.round(ms), before: api.filter((r) => r.at <= wall).length, all: api.length, names: api.map((r) => r.name) };
}

async function run(browser, origin) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
    locale: 'en-GB', timezoneId: 'Africa/Lagos', ignoreHTTPSErrors: /127\.0\.0\.1|localhost/.test(origin),
  });
  try {
    await context.addInitScript((value) => {
      window.localStorage.setItem('wmt-auth', value);
      const look = () => {
        const box = document.querySelector('main [role="checkbox"]:not([aria-disabled="true"])');
        if (!box || !box.getClientRects().length) return void requestAnimationFrame(look);
        requestAnimationFrame(() => { window.__tickable = performance.now(); });
      };
      requestAnimationFrame(look);
    }, session);
    const first = await phone(context);
    const cold = await open(first, origin);
    await first.evaluate(() => Promise.race([navigator.serviceWorker?.ready, new Promise((r) => setTimeout(r, 20_000))]).then(() => undefined));
    await first.close();
    const second = await phone(context);
    const warm = await open(second, origin);
    return { cold, warm };
  } finally {
    await context.close();
  }
}

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--ignore-certificate-errors'] });
const results = targets.map((t) => ({ ...t, runs: [] }));
try {
  for (let i = 0; i < RUNS; i += 1) for (const r of results) r.runs.push(await run(browser, r.origin));
} finally {
  await browser.close();
}

const pick = (list, q) => [...list].sort((a, b) => a - b)[Math.max(0, Math.ceil(list.length * q) - 1)];
const s = (ms) => (ms / 1000).toFixed(2) + ' s';
console.log(`Today, first tickable action (${RUNS} runs)\n\n| Build | Open | p50 | p75 | max | API requests before it | in all |\n|---|---|---|---|---|---|---|`);
for (const r of results) {
  for (const kind of ['cold', 'warm']) {
    const of = (key) => r.runs.map((x) => x[kind][key]);
    console.log(`| ${r.label} | ${kind} | ${s(pick(of('ms'), 0.5))} | ${s(pick(of('ms'), 0.75))} | ${s(Math.max(...of('ms')))} | ${pick(of('before'), 0.5)} | ${pick(of('all'), 0.5)} |`);
  }
}
mkdirSync('test-results', { recursive: true });
writeFileSync('test-results/today-speed.json', JSON.stringify(results, null, 2));
