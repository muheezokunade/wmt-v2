#!/usr/bin/env node
// G-15 speed (#27, 15 Dec, Muheez's phone test: "Quran is taking time to load"). How long the Mushaf
// reader takes on a mid phone over 4G, measured in Chromium at 390 px with the network and CPU slowed:
//   - cold open: a fresh browser (no cache) opens the reader on one page;
//   - page turn: Next page, twice;
//   - reopen: the reader opened again in the same browser.
// Each step records when the page's 15 lines show (Uthmani text) and when its own Mushaf glyph font
// is on, then every request that step made: the reader Worker's Server-Timing (auth, cache hit/miss,
// Quran Foundation), the fonts, the staging Supabase calls and the app's JavaScript.
//
//   node scripts/reader-speed.mjs <label>=<origin> [<label>=<origin> ...]
//
// Signs in as the staging e2e member from e2e/.auth/session.json (e2e/setup-member.mjs). Writes
// test-results/reader-speed.json and a Markdown summary (to $GITHUB_STEP_SUMMARY in Actions).
// Prints timings, sizes and hosts only: no token, no member data, no Qur'an text.
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const targets = process.argv.slice(2).map((arg) => {
  const at = arg.indexOf('=');
  return { label: arg.slice(0, at), origin: arg.slice(at + 1).replace(/\/$/, '') };
});
if (!targets.length || targets.some((t) => !t.label || !/^https:\/\/[a-z0-9-]+\.wmt-v2\.pages\.dev$/.test(t.origin))) {
  throw new Error('Usage: reader-speed.mjs label=https://<preview>.wmt-v2.pages.dev ...');
}
const session = readFileSync('e2e/.auth/session.json', 'utf8');
// Lighthouse's mobile defaults: "Slow 4G" (150 ms round trip, 1.6 Mbps down, 750 kbps up), CPU 4x slower.
const profiles = [
  { name: '4G (150 ms, 1.6 Mbps), CPU 4x', latency: 150, down: 1.6, up: 0.75, cpu: 4 },
];
// Pages 3 to 5: the reader e2e runs on staging use the first pages (page 50 didn't show in the first
// run here), and these stay away from the e2e member's khatm pages (11 to 13).
const PAGE = Number(process.env.READER_PAGE || 3);
const TIMEOUT = 60_000;

const host = (url) => { try { return new URL(url).host; } catch { return ''; } };
const kind = (entry, origin) => {
  const h = host(entry.name);
  if (h.startsWith('wmt-quran')) return 'reader Worker';
  if (h === 'verses.quran.foundation') return entry.name.includes('/fonts/') ? 'Mushaf font' : 'Quran Foundation';
  if (h.endsWith('.supabase.co')) return 'staging Supabase';
  if (h === new URL(origin).host) return /\.js($|\?)/.test(entry.name) ? 'app JavaScript' : /\.woff2?($|\?)/.test(entry.name) ? 'app font' : 'app other';
  return 'other';
};
const short = (entry) => {
  const url = new URL(entry.name);
  // Paths only (no query strings, which can hold tokens), with ids shortened.
  return url.host.split('.')[0] + url.pathname.replace(/[0-9a-f]{8}-[0-9a-f-]{27,}/g, '<id>');
};

async function step(page, origin, name, action, pageNumber, navigates = false) {
  // A navigation starts a new document, whose clock starts at 0.
  const mark = navigates ? 0 : await page.evaluate(() => performance.now());
  const started = Date.now();
  await action();
  const region = page.getByRole('region', { name: 'Mushaf page ' + pageNumber });
  let shown = null;
  let failed = null;
  try {
    await region.waitFor({ state: 'visible', timeout: TIMEOUT });
    shown = Date.now() - started;
  } catch {
    // What the screen shows instead (a status line, an error, the sign-in page), without member data.
    const said = await page.getByRole('status').allInnerTexts().catch(() => []);
    const title = await page.getByRole('heading').first().innerText().catch(() => '');
    failed = `page ${pageNumber} not shown after ${TIMEOUT / 1000} s on ${new URL(page.url()).pathname}`
      + (title ? `; heading "${title.slice(0, 60)}"` : '') + (said.length ? `; status "${said.join(' / ').slice(0, 120)}"` : '');
  }
  let glyphs = null;
  if (!failed) try {
    await page.locator(`[style*="WmtQpc${pageNumber}"]`).first().waitFor({ state: 'attached', timeout: TIMEOUT });
    glyphs = Date.now() - started;
  } catch { /* the glyph font never came: recorded as null */ }
  await page.waitForTimeout(1500); // let the step's last requests (prefetch, audio list) finish
  const entries = await page.evaluate((since) => performance.getEntriesByType('resource')
    .filter((entry) => entry.startTime >= since)
    .map((entry) => ({
      name: entry.name, start: Math.round(entry.startTime - since), duration: Math.round(entry.duration),
      bytes: entry.transferSize, encoded: entry.encodedBodySize, status: entry.responseStatus ?? null,
      serverTiming: entry.serverTiming?.map((t) => t.name + (t.description ? '(' + t.description + ')' : '') + '=' + Math.round(t.duration)).join(' ') ?? '',
    })), mark);
  const requests = entries.map((entry) => ({ ...entry, kind: kind(entry, origin), path: short(entry) })).map(({ name: _name, ...rest }) => rest);
  if (failed) {
    console.log(`${name}: ${failed}. Requests so far:`);
    for (const r of requests) console.log(`  ${r.start} ms +${r.duration} ms ${r.status ?? ''} ${r.kind}: ${r.path} ${r.serverTiming}`);
  }
  return { name, page: pageNumber, shownMs: shown, glyphsMs: glyphs, failed, requests };
}

async function measure(target, profile) {
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true,
      locale: 'en-GB', timezoneId: 'Africa/Lagos',
    });
    await context.addInitScript(([value, until]) => {
      window.localStorage.setItem('wmt.remember_until', until);
      window.localStorage.setItem('wmt-auth', value);
      performance.setResourceTimingBufferSize(2000);
    }, [session, String(Date.now() + 86_400_000)]);
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.emulateNetworkConditions', {
      offline: false, latency: profile.latency,
      downloadThroughput: (profile.down * 1024 * 1024) / 8, uploadThroughput: (profile.up * 1024 * 1024) / 8,
    });
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: profile.cpu });
    const url = `${target.origin}/grow/quran/read?page=${PAGE}`;
    const steps = [];
    const run = async (...args) => { const s = await step(page, target.origin, ...args); steps.push(s); return !s.failed; };
    // Next page goes forward in the Mushaf (page + 1).
    const ok = await run('cold open', () => page.goto(url, { waitUntil: 'commit' }), PAGE, true)
      && await run('page turn 1', () => page.getByRole('button', { name: 'Next page' }).click(), PAGE + 1)
      && await run('page turn 2', () => page.getByRole('button', { name: 'Next page' }).click(), PAGE + 2)
      && await run('reopen', () => page.goto(url, { waitUntil: 'commit' }), PAGE, true);
    return { target: target.label, origin: target.origin, profile: profile.name, steps, ...(ok ? {} : { error: steps.at(-1).failed }) };
  } finally {
    await browser.close();
  }
}

const results = [];
for (const profile of profiles) {
  for (const target of targets) {
    try {
      results.push(await measure(target, profile));
    } catch (error) {
      results.push({ target: target.label, origin: target.origin, profile: profile.name, error: String(error?.message ?? error).split('\n')[0] });
    }
  }
}

mkdirSync('test-results', { recursive: true });
writeFileSync('test-results/reader-speed.json', JSON.stringify(results, null, 2));

const kb = (bytes) => (bytes / 1024).toFixed(0) + ' KB';
const ms = (value) => (value === null || value === undefined ? '—' : (value / 1000).toFixed(2) + ' s');
const lines = [`### Reader speed (G-15), Mushaf page ${PAGE} at 390 px`, ''];
for (const result of results) {
  lines.push(`#### ${result.target}: ${result.profile}`, '');
  if (result.error) { lines.push('Failed: ' + result.error, ''); continue; }
  lines.push('| Step | Lines shown | Glyph font on | Requests | Bytes | Worker (Server-Timing) |', '|---|---|---|---|---|---|');
  for (const s of result.steps) {
    const worker = s.requests.filter((r) => r.kind === 'reader Worker')
      .map((r) => `${r.path.replace(/^wmt-quran-[a-z]+/, '')} ${r.duration} ms [${r.serverTiming}]`).join('<br>');
    const bytes = s.requests.reduce((sum, r) => sum + (r.bytes || 0), 0);
    lines.push(`| ${s.name} | ${ms(s.shownMs)} | ${ms(s.glyphsMs)} | ${s.requests.length} | ${kb(bytes)} | ${worker || '—'} |`);
  }
  const cold = result.steps[0];
  const byKind = {};
  for (const r of cold.requests) {
    const k = (byKind[r.kind] ??= { n: 0, bytes: 0, end: 0 });
    k.n += 1; k.bytes += r.bytes || 0; k.end = Math.max(k.end, r.start + r.duration);
  }
  lines.push('', 'Cold open by kind (count, bytes, last one done at):', '');
  for (const [k, v] of Object.entries(byKind).sort((a, b) => b[1].end - a[1].end)) lines.push(`- ${k}: ${v.n}, ${kb(v.bytes)}, ${ms(v.end)}`);
  lines.push('', '<details><summary>Cold open waterfall</summary>', '', '| Start | Took | Bytes | Request | Server-Timing |', '|---|---|---|---|---|');
  for (const r of [...cold.requests].sort((a, b) => a.start - b.start)) {
    lines.push(`| ${r.start} | ${r.duration} | ${kb(r.bytes || 0)} | ${r.kind}: ${r.path} | ${r.serverTiming} |`);
  }
  lines.push('', '</details>', '');
}
console.log(lines.join('\n'));
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join('\n') + '\n');
if (results.some((r) => r.error)) process.exitCode = 1;
