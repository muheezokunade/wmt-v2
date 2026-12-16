/** TH-01 local-only visual/contrast harness. It never opens staging or production. */
import { mkdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { chromium, expect } from '@playwright/test';
import sharp from 'sharp';

const require = createRequire(import.meta.url);
const axePath = require.resolve('axe-core/axe.min.js');
const ref = new URL(process.env.LOOKS_BASELINE_URL ?? 'http://127.0.0.1:5174');
const candidate = new URL(process.env.LOOKS_CANDIDATE_URL ?? 'http://127.0.0.1:5173');
const plainCandidate = new URL(process.env.LOOKS_PLAIN_URL ?? 'http://127.0.0.1:5175');
const local = new Set(['127.0.0.1', 'localhost', '[::1]']);
if ([ref, candidate, plainCandidate].some((url) => !local.has(url.hostname) || url.protocol !== 'http:') || new Set([ref.origin, candidate.origin, plainCandidate.origin]).size !== 3) {
  throw new Error('Use three distinct local HTTP servers. Remote environments are not allowed.');
}
const fixed = new Date('2026-12-16T09:30:00Z');
const routes = [
  ['today', '/dev/today'], ['goals', '/dev/goals'], ['community', '/dev/community'],
  ['grow-quran', '/dev/quran'], ['you', '/dev/you'], ['family', '/dev/family'],
  ['close', '/dev/today/close'], ['settings', '/dev/you/settings'],
  ['goal-new', '/dev/goals/new'], ['goals-plan', '/dev/goals/plan'],
  ['notifications', '/dev/today/notifications'], ['community-new', '/dev/community/new'],
  ['community-post', '/dev/community/post/sample'], ['community-moderation', '/dev/community/moderation'],
  ['seasons', '/dev/seasons'], ['weekly-story', '/dev/weekly-story'], ['learn', '/dev/learn'],
  ['money', '/dev/money'], ['money-goals', '/dev/money/goals'], ['money-budget', '/dev/money/budget'],
  ['donations', '/dev/donations'], ['donations-history', '/dev/donations/history'],
  ['reader', '/dev/quran/read?page=604'], ['quran-index', '/dev/quran/index'],
  ['revision', '/dev/quran/revision'], ['recitation', '/dev/quran/check'],
  ['membership', '/dev/you/membership?paid'], ['renewal', '/dev/you/membership?renewal'],
  ['delete', '/dev/you/delete'], ['admin-payments', '/dev/admin-payments'],
  ['admin-families', '/dev/family/admin'], ['admin-members', '/dev/you/members'],
  ['admin-free-days', '/dev/you/free-days'], ['admin-missed-days', '/dev/you/missed-days'],
  ['admin-extensions', '/dev/you/extensions'], ['signin', '/signin'],
  ['not-found', '/not-a-real-looks-route'], ['route-error', '/dev/crash'],
  ['website-excluded', '/about'], ['public-excluded', '/privacy'],
];
const sizes = [[390, 844], [820, 1180], [1440, 900]];
const filter = process.env.LOOKS_ROUTE_FILTER ? new RegExp(process.env.LOOKS_ROUTE_FILTER) : /^/;
const output = path.resolve(process.env.LOOKS_OUTPUT ?? 'test-results/looks');
await mkdir(output, { recursive: true });

const browser = await chromium.launch({
  executablePath: process.env.LOOKS_CHROMIUM || undefined,
  args: ['--no-sandbox'],
});
const origins = new Set([ref.origin, candidate.origin, plainCandidate.origin]);
const statuses = [];
let picker;
async function checkPicker() {
  const context = await browser.newContext({ reducedMotion: 'reduce', timezoneId: 'UTC', serviceWorkers: 'block' });
  try {
    const page = await context.newPage();
    await context.route('**/*', (route) => {
      const url = new URL(route.request().url());
      return origins.has(url.origin) ? route.continue() : route.abort();
    });
    await page.clock.setFixedTime(new Date('2026-12-16T04:33:00Z'));
    await page.goto(new URL('/dev/you/settings', candidate).href);
    const group = page.getByRole('radiogroup', { name: 'Look' });
    await expect(group.getByRole('radio')).toHaveCount(4);
    await group.getByRole('radio', { name: /^Dusk/ }).check();
    await expect(page.locator('html')).toHaveAttribute('data-look', 'dusk');
    await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#141118');
    await page.reload();
    await expect(group.getByRole('radio', { name: /^Dusk/ })).toBeChecked();
    await expect(page.locator('html')).toHaveAttribute('data-look', 'dusk');
    await page.evaluate(() => localStorage.setItem('wmt.look.prayers', JSON.stringify({
      fajr: '05:34', maghrib: '18:28', tz: 'Africa/Lagos',
    })));
    await group.getByRole('radio', { name: /^Auto/ }).check();
    await expect(page.locator('html')).toHaveAttribute('data-look', 'dusk');
    await page.clock.setFixedTime(new Date('2026-12-16T04:34:00Z'));
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await expect(page.locator('html')).toHaveAttribute('data-look', 'dawn');
    await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#f6f1e8');
    await page.goto(new URL('/about', candidate).href);
    await expect(page.locator('html')).toHaveAttribute('data-look', 'plain');
    await page.addInitScript(() => localStorage.setItem('wmt.look', 'dawn'));
    await page.goto(new URL('/dev/you/settings', plainCandidate).href);
    await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();
    await expect(page.getByRole('radiogroup', { name: 'Look' })).toHaveCount(0);
    await expect(page.locator('html')).toHaveAttribute('data-look', 'plain');
  } finally {
    await context.close();
  }
}

async function capture({ origin, pathname, label, expected, size, checkAxe }) {
  const [width, height] = size;
  const ctx = await browser.newContext({
    viewport: { width, height }, deviceScaleFactor: 1, locale: 'en-GB', timezoneId: 'Africa/Lagos',
    reducedMotion: 'reduce', serviceWorkers: 'block', hasTouch: width !== 1440,
  });
  try {
    const page = await ctx.newPage();
    const pageErrors = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));
    await ctx.route('**/*', (route) => {
      const url = new URL(route.request().url());
      return origins.has(url.origin) || ['data:', 'blob:'].includes(url.protocol)
        ? route.continue() : route.abort();
    });
    await page.clock.setFixedTime(fixed);
    await page.addInitScript((theme) => localStorage.setItem('wmt.look', theme), label);
    await page.goto(new URL(pathname, origin).href, { waitUntil: 'networkidle' });
    await page.locator('#root > *').first().waitFor({ state: 'visible', timeout: 10000 });
    await page.evaluate(async () => { await document.fonts.ready; });
    const shown = await page.locator('html').getAttribute('data-look');
    if (expected !== null && shown !== expected) throw new Error(`Expected ${expected}, got ${shown}`);
    const routeActual = new URL(page.url()).pathname;
    if (routeActual !== new URL(pathname, origin).pathname) throw new Error(`Unexpected redirect to ${routeActual}`);
    const horizontalScroll = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
    const png = await page.screenshot({ animations: 'disabled', fullPage: true });
    const violations = [];
    const incomplete = [];
    if (checkAxe) {
      await page.addScriptTag({ path: axePath });
      const results = await page.evaluate(() => window.axe.run({ runOnly: ['color-contrast'] }));
      for (const item of results.violations) {
        for (const node of item.nodes) violations.push({ target: node.target, detail: node.failureSummary });
      }
      for (const item of results.incomplete) {
        for (const node of item.nodes) incomplete.push(node.target);
      }
    }
    return { png, violations, incomplete, horizontalScroll, pageErrors };
  } finally {
    await ctx.close();
  }
}

async function countPixels(a, b) {
  const pixelData = (png) => sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const [one, two] = await Promise.all([pixelData(a), pixelData(b)]);
  if (one.info.width !== two.info.width || one.info.height !== two.info.height) {
    return { dimensions: [one.info.width, one.info.height, two.info.width, two.info.height] };
  }
  let changedPixels = 0;
  for (let i = 0; i < one.data.length; i += 4) {
    if (one.data[i] !== two.data[i] || one.data[i + 1] !== two.data[i + 1]
      || one.data[i + 2] !== two.data[i + 2] || one.data[i + 3] !== two.data[i + 3]) changedPixels++;
  }
  return { changedPixels };
}

try {
  const targets = routes.filter(([slug]) => filter.test(slug));
  if (!targets.length) throw new Error('No routes matched the filter.');
  try {
    await checkPicker();
    picker = { passed: true };
  } catch (error) {
    picker = { passed: false, error: error.message };
  }
  console.log('Settings picker, persistence, Auto visibility and flag off:', JSON.stringify(picker));
  await Promise.all(sizes.map(async (size) => {
    const [width] = size;
    for (const [slug, pathname] of targets) {
      const row = { slug, pathname, width, looks: {} };
      try {
        const prior = await capture({ origin: ref, pathname, label: 'plain', expected: null, size, checkAxe: false });
        await writeFile(path.join(output, `${width}-${slug}-main.png`), prior.png);
        const plainOff = await capture({ origin: plainCandidate, pathname, label: 'dusk', expected: 'plain', size, checkAxe: false });
        row.plain = await countPixels(prior.png, plainOff.png);
        for (const label of ['plain', 'dawn', 'dusk']) {
          const expected = slug.endsWith('-excluded') ? 'plain' : label;
          const { png, ...result } = await capture({ origin: candidate, pathname, label, expected, size, checkAxe: true });
          await writeFile(path.join(output, `${width}-${slug}-${label}.png`), png);
          row.looks[label] = result;
          if (label === 'plain') row.enabledPlain = await countPixels(prior.png, png);
        }
      } catch (error) {
        row.error = error.message;
      }
      statuses.push(row);
      console.log(`${width} ${slug}: ${row.error || JSON.stringify(row.plain)}; contrast failures ${Object.values(row.looks).reduce((n, look) => n + look.violations.length, 0)}`);
    }
  }));
} finally {
  await browser.close();
  await writeFile(path.join(output, 'results.json'), JSON.stringify({ picker, routes: statuses }, null, 2));
}
if (!picker?.passed || statuses.some((row) => row.error || row.plain?.changedPixels !== 0
  || (row.slug !== 'settings' && row.enabledPlain?.changedPixels !== 0)
  || Object.values(row.looks).some((value) => value.horizontalScroll || value.violations.length || value.pageErrors.length))) process.exitCode = 1;
