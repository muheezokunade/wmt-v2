#!/usr/bin/env node
// G-15 speed (#27, 15 Dec): mobile Lighthouse on the Mushaf reader route, signed in as the staging
// e2e member (e2e/.auth/session.json). The reader needs a session, so Lighthouse drives a Chromium
// that already holds it in localStorage (--disable-storage-reset keeps it).
//
//   node scripts/reader-lighthouse.mjs <label>=<origin> [<label>=<origin> ...]
//
// Writes test-results/reader-lighthouse.json and a Markdown table (to $GITHUB_STEP_SUMMARY in Actions).
// Prints scores, timings and sizes only: no token and no member data.
import { execFileSync } from 'node:child_process';
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from '@playwright/test';

const targets = process.argv.slice(2).map((arg) => {
  const at = arg.indexOf('=');
  return { label: arg.slice(0, at), origin: arg.slice(at + 1).replace(/\/$/, '') };
});
if (!targets.length || targets.some((t) => !t.label || !/^https:\/\/[a-z0-9-]+\.wmt-v2\.pages\.dev$/.test(t.origin))) {
  throw new Error('Usage: reader-lighthouse.mjs label=https://<preview>.wmt-v2.pages.dev ...');
}
const session = readFileSync('e2e/.auth/session.json', 'utf8');
const PAGE = Number(process.env.READER_PAGE || 3);
mkdirSync('test-results', { recursive: true });

async function audit(origin, out) {
  // A profile that already holds the session: Playwright's Chromium writes it, then Lighthouse opens
  // the same Chromium on that profile (its own --user-data-dir comes after chrome-launcher's, so it wins).
  const profile = mkdtempSync(join(tmpdir(), 'wmt-lh-'));
  try {
    const context = await chromium.launchPersistentContext(profile, { channel: 'chromium', headless: true });
    const page = context.pages()[0] || (await context.newPage());
    await page.goto(`${origin}/`, { waitUntil: 'domcontentloaded' });
    await page.evaluate(([value, until]) => {
      localStorage.setItem('wmt.remember_until', until);
      localStorage.setItem('wmt-auth', value);
    }, [session, String(Date.now() + 86_400_000)]);
    await context.close();
    execFileSync('npm', ['exec', '--yes', '--package=lighthouse@13.7.0', '--', 'lighthouse',
      `${origin}/grow/quran/read?page=${PAGE}`, '--disable-storage-reset',
      `--chrome-flags=--headless=new --no-sandbox --disable-dev-shm-usage --user-data-dir=${profile}`,
      '--only-categories=performance', '--form-factor=mobile', '--throttling-method=simulate',
      '--output=json', `--output-path=${out}`, '--quiet'],
    { stdio: 'inherit', env: { ...process.env, CHROME_PATH: chromium.executablePath() } });
  } finally {
    rmSync(profile, { recursive: true, force: true });
  }
  const lhr = JSON.parse(readFileSync(out, 'utf8'));
  const a = lhr.audits;
  const ms = (id) => Math.round(a[id]?.numericValue ?? NaN);
  const items = a['resource-summary']?.details?.items || [];
  const kb = (type) => Math.round((items.find((i) => i.resourceType === type)?.transferSize || 0) / 1024);
  return {
    finalUrl: new URL(lhr.finalDisplayedUrl || lhr.finalUrl).pathname,
    score: Math.round((lhr.categories.performance.score ?? 0) * 100),
    fcp: ms('first-contentful-paint'), lcp: ms('largest-contentful-paint'), tbt: ms('total-blocking-time'),
    si: ms('speed-index'), cls: a['cumulative-layout-shift']?.numericValue ?? null,
    totalKB: kb('total'), scriptKB: kb('script'), fontKB: kb('font'),
    observedLcp: Math.round(a.metrics?.details?.items?.[0]?.observedLargestContentfulPaint ?? NaN),
    lcpElement: lcpElement(a),
  };
}

// G-15d (#27, 17 Dec): which element Lighthouse took as the largest paint, so a change in LCP can be
// traced to the page text, a heading or a placeholder. Only the element's tag, class and a short label.
function lcpElement(a) {
  const walk = (value) => {
    if (!value || typeof value !== 'object') return null;
    if (value.type === 'node' && (value.selector || value.nodeLabel)) return value;
    for (const item of Array.isArray(value) ? value : Object.values(value)) {
      const found = walk(item);
      if (found) return found;
    }
    return null;
  };
  const node = walk(a['largest-contentful-paint-element']?.details) ?? walk(a['lcp-breakdown-insight']?.details);
  if (!node) return 'unknown';
  const label = String(node.nodeLabel ?? '').replace(/\s+/g, ' ').slice(0, 40);
  return `${String(node.selector ?? '').slice(-80)} "${label}"`.replace(/\|/g, '/');
}

const results = [];
for (const t of targets) {
  try {
    results.push({ ...t, ...(await audit(t.origin, `test-results/reader-lighthouse-${t.label}.json`)) });
  } catch (error) {
    results.push({ ...t, error: String(error?.message || error).slice(0, 300) });
    process.exitCode = 1;
  }
}
writeFileSync('test-results/reader-lighthouse.json', JSON.stringify(results, null, 2));
const lines = [
  `### Mobile Lighthouse on the reader (/grow/quran/read?page=${PAGE}, signed in)`, '',
  '| Build | Score | FCP | LCP | TBT | Speed index | CLS | Transfer | JS | Fonts | Ended on | LCP unthrottled | LCP element |',
  '|---|---|---|---|---|---|---|---|---|---|---|---|---|',
  ...results.map((r) => r.error
    ? `| ${r.label} | failed: ${r.error.replace(/\|/g, '/')} |||||||||| `
    : `| ${r.label} | ${r.score} | ${r.fcp} ms | ${r.lcp} ms | ${r.tbt} ms | ${r.si} ms | ${r.cls?.toFixed(3)} | ${r.totalKB} KB | ${r.scriptKB} KB | ${r.fontKB} KB | ${r.finalUrl} | ${r.observedLcp} ms | ${r.lcpElement} |`),
  '',
];
console.log(lines.join('\n'));
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join('\n') + '\n');
