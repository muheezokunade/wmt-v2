// P1 (Reviewer, #27 15 Dec 17:45): why "Send me a code" is slow on staging. Measures each step,
// staging only, synthetic @example.com addresses only, and at most 5 code emails per run (Resend
// Free allows 100 a day):
//   1. /auth/v1/otp called directly, 3 times: Supabase Auth on Nano plus its SMTP hand-off to Resend
//      (Auth answers only after the email has been handed over).
//   2. The real sign-in page at 390 px, throttled to slow 4G with a 4x slower CPU, then unthrottled:
//      page load, the tap, Cloudflare Turnstile (script and check), the /otp request, and the code
//      screen, each timed from the tap.
//   3. Supabase's own auth log lines for those requests (management API), for the server-side time.
// Prints a table and writes otp-timing.json. Never prints keys.
//
//   SITE_URL=… SUPABASE_URL=… SUPABASE_ANON_KEY=… PROJECT_REF=… SUPABASE_ACCESS_TOKEN=… node otp-timing.mjs

import { chromium } from '@playwright/test';
import { writeFileSync } from 'node:fs';

const env = (name) => {
  const v = process.env[name];
  if (!v) throw new Error(`${name} is missing`);
  return v;
};
const SITE = env('SITE_URL').replace(/\/$/, '');
const SUPABASE_URL = env('SUPABASE_URL');
const ANON = env('SUPABASE_ANON_KEY');
const PROJECT_REF = env('PROJECT_REF');
if (PROJECT_REF === 'hnrqxljywcecfucvtyrh') throw new Error('Staging only.');
const RUN = Date.now().toString(36);
// Resend's own test inbox: accepted and "delivered" without a real mailbox (resend.com/docs, test emails).
// @example.com can't be used: the provider refuses it, so Auth answers 500 (first run, 15 Dec).
const address = (n) => `delivered+wmt-otp-${RUN}-${n}@resend.dev`;
const results = { site: SITE, run: RUN, direct: [], browser: [], logs: [] };
const started = new Date();

// 1. Direct (SKIP_DIRECT=1 skips it).
for (let n = 1; n <= (process.env.SKIP_DIRECT === '1' ? 0 : 3); n += 1) {
  const t0 = performance.now();
  const res = await fetch(`${SUPABASE_URL}/auth/v1/otp`, {
    method: 'POST',
    headers: { apikey: ANON, 'content-type': 'application/json' },
    body: JSON.stringify({ email: address(n), create_user: true }),
  });
  const ms = Math.round(performance.now() - t0);
  const body = res.ok ? '' : (await res.text()).slice(0, 160);
  results.direct.push({ n, status: res.status, ms, body });
  console.log(`DIRECT|${n}|status=${res.status}|ms=${ms}${body ? `|${body}` : ''}`);
}

// 2. Browser.
async function tap(n, throttled) {
  // HEADED=1 (run under xvfb): a real, windowed Chromium, which Cloudflare treats like a member's browser.
  const browser = await chromium.launch({ headless: process.env.HEADED !== '1' });
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
    userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  if (throttled) {
    // Lighthouse's mobile "slow 4G": 150 ms RTT, 1.6 Mbps down, 750 kbps up; CPU 4x slower.
    await cdp.send('Network.enable');
    await cdp.send('Network.emulateNetworkConditions', {
      offline: false, latency: 150, downloadThroughput: (1.6 * 1024 * 1024) / 8, uploadThroughput: (750 * 1024) / 8,
    });
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  }
  const events = [];
  let tapAt = 0;
  const rel = () => (tapAt ? Math.round(performance.now() - tapAt) : null);
  page.on('request', (r) => {
    const u = r.url();
    if (u.includes('challenges.cloudflare.com') || u.includes('/auth/v1/')) events.push({ at: rel(), what: 'start', url: u.split('?')[0] });
  });
  page.on('requestfinished', (r) => {
    const u = r.url();
    if (u.includes('challenges.cloudflare.com') || u.includes('/auth/v1/')) events.push({ at: rel(), what: 'end', url: u.split('?')[0] });
  });
  const t0 = performance.now();
  await page.goto(`${SITE}/signin`, { waitUntil: 'load', timeout: 90_000 });
  const field = page.getByLabel(/email/i).first();
  await field.waitFor({ timeout: 60_000 });
  const loadMs = Math.round(performance.now() - t0);
  const turnstileKey = await page.evaluate(() => Boolean(document.querySelector('script[src*="challenges.cloudflare.com"]')));
  await field.fill(address(n));
  // TYPE_MS: time a member spends typing her email before tapping (same for before and after).
  await page.waitForTimeout(Number(process.env.TYPE_MS ?? '0'));
  tapAt = performance.now();
  await page.getByRole('button', { name: 'Send me a code' }).click();
  let doneMs = null;
  let outcome = 'code screen';
  try {
    await page.waitForURL(/\/signin\/code/, { timeout: 75_000 });
    doneMs = rel();
  } catch {
    outcome = (await page.locator('[role="alert"], .error, p').allInnerTexts()).join(' / ').slice(0, 200) || 'timed out';
  }
  const otpStart = events.find((e) => e.what === 'start' && e.url.endsWith('/auth/v1/otp'))?.at ?? null;
  const otpEnd = events.find((e) => e.what === 'end' && e.url.endsWith('/auth/v1/otp'))?.at ?? null;
  const tsScriptEnd = events.find((e) => e.what === 'end' && e.url.includes('turnstile/v0/api.js'))?.at ?? null;
  const tsRequests = events.filter((e) => e.what === 'start' && e.url.includes('challenges.cloudflare.com')).length;
  const row = {
    n, throttled, loadMs, turnstileScriptBeforeTap: turnstileKey, tsScriptLoadedMs: tsScriptEnd, cloudflareRequests: tsRequests,
    beforeOtpMs: otpStart, otpMs: otpStart !== null && otpEnd !== null ? otpEnd - otpStart : null, afterOtpMs: doneMs !== null && otpEnd !== null ? doneMs - otpEnd : null,
    totalMs: doneMs, otpCalls: events.filter((e) => e.what === 'start' && e.url.endsWith('/auth/v1/otp')).length, outcome,
  };
  results.browser.push(row);
  console.log(`BROWSER|${process.env.LABEL ? `${process.env.LABEL}|` : ''}${throttled ? 'slow-4G' : 'unthrottled'}|load=${loadMs}|turnstile_script_loaded=${row.tsScriptLoadedMs}|cloudflare_requests=${tsRequests}|tap_to_otp_start=${otpStart}|otp=${row.otpMs}|otp_to_code_screen=${row.afterOtpMs}|tap_to_code_screen=${doneMs}|otp_calls=${row.otpCalls}|${outcome}`);
  await browser.close();
}
if (process.env.ONLY_SLOW === '1') {
  await tap(4, true);
} else if (process.env.SKIP_BROWSER !== '1') {
  await tap(4, true);
  await tap(5, false);
}

// 3. Supabase's auth logs for this run.
if (process.env.SKIP_LOGS !== '1') {
await new Promise((r) => setTimeout(r, 20_000));
const sql = `select timestamp, event_message from auth_logs where event_message like '%${RUN}%' or (event_message like '%/otp%' and event_message like '%duration%') order by timestamp limit 60`;
const url = new URL(`https://api.supabase.com/v1/projects/${PROJECT_REF}/analytics/endpoints/logs`);
url.searchParams.set('sql', sql);
url.searchParams.set('iso_timestamp_start', new Date(started.getTime() - 60_000).toISOString());
url.searchParams.set('iso_timestamp_end', new Date().toISOString());
try {
  const res = await fetch(url, { headers: { Authorization: `Bearer ${env('SUPABASE_ACCESS_TOKEN')}` } });
  const body = await res.json();
  for (const r of body.result ?? []) {
    let m = r.event_message;
    try {
      const j = JSON.parse(m);
      m = JSON.stringify({ msg: j.msg, path: j.path, status: j.status, duration: j.duration, mail_type: j.mail_type, error: j.error, component: j.component });
    } catch { /* plain text */ }
    const line = String(m).slice(0, 300);
    results.logs.push({ at: new Date(Number(r.timestamp) / 1000).toISOString(), line });
    console.log(`LOG|${new Date(Number(r.timestamp) / 1000).toISOString()}|${line}`);
  }
  if (!res.ok) console.log(`LOG|management API ${res.status}|${JSON.stringify(body).slice(0, 200)}`);
} catch (error) {
  console.log(`LOG|could not read auth logs: ${error.message}`);
}
}
writeFileSync('otp-timing.json', JSON.stringify(results, null, 2));
console.log(`SENT|${results.direct.length + results.browser.length} code requests to Resend's test inbox (delivered@resend.dev)`);
