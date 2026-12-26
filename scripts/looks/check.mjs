/** TH-01 local-only visual/contrast harness. It never opens staging or production. */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { chromium, expect } from '@playwright/test';
import sharp from 'sharp';
import { changedOnPurpose, plainOk } from './changed-on-purpose.mjs';
import { runSteps, secondHalf } from './second-half.mjs';

const require = createRequire(import.meta.url);
const axePath = require.resolve('axe-core/axe.min.js');
const ref = new URL(process.env.LOOKS_BASELINE_URL ?? 'http://127.0.0.1:5174');
const candidate = new URL(process.env.LOOKS_CANDIDATE_URL ?? 'http://127.0.0.1:5173');
const plainCandidate = new URL(process.env.LOOKS_PLAIN_URL ?? 'http://127.0.0.1:5175');
const local = new Set(['127.0.0.1', 'localhost', '[::1]']);
if ([ref, candidate, plainCandidate].some((url) => !local.has(url.hostname) || url.protocol !== 'http:') || new Set([ref.origin, candidate.origin, plainCandidate.origin]).size !== 3) {
  throw new Error('Use three distinct local HTTP servers. Remote environments are not allowed.');
}
const testAuth = process.env.LOOKS_AUTHENTICATED === '1';
const fixed = testAuth ? new Date() : new Date('2026-12-16T09:30:00Z');
let syntheticSession;
let localApi;
if (testAuth) {
  localApi = new URL(process.env.LOOKS_LOCAL_SUPABASE_URL ?? 'http://127.0.0.1:54321');
  if (!local.has(localApi.hostname) || localApi.protocol !== 'http:') throw new Error('Use isolated local Supabase.');
  const session = await readFile('e2e/.auth/session.json', 'utf8');
  const parsed = JSON.parse(session);
  const claims = JSON.parse(Buffer.from(parsed.access_token.split('.')[1], 'base64url').toString());
  const issuer = new URL(claims.iss);
  if (!local.has(issuer.hostname) || issuer.port !== localApi.port ||
      !/^[^@]+@example\.test$/i.test(parsed.user?.email ?? '') || claims.role !== 'authenticated') {
    throw new Error('Only the existing isolated local synthetic fixture session is allowed.');
  }
  syntheticSession = session;
}
const routes = [
  ['today', '/dev/today'], ['goals', '/dev/goals'], ['community', '/dev/community'],
  ['today-first-day', '/dev/today?new'], ['today-overdue', '/dev/today?overdue'],
  ['today-locked', '/dev/today?locked'], ['today-long-name', '/dev/today?long'],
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
  ['signin-code', '/signin/code'], ['invite-empty', '/invite/looks-synthetic'],
  ['certificate-verify-excluded', '/verify/looks-synthetic'],
  ['terms-excluded', '/terms'], ['contact-excluded', '/contact'],
  ['not-found', '/not-a-real-looks-route'], ['route-error', '/dev/crash'],
  ['website-excluded', '/about'], ['public-excluded', '/privacy'],
  ...secondHalf,
];
const qaId = (name) => {
  const value = process.env[name];
  if (!value) return null;
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value)) throw new Error('Invalid local fixture identifier: ' + name);
  return value;
};
const goalId = testAuth ? qaId('LOOKS_GOAL_ID') : null;
const missId = testAuth ? qaId('LOOKS_MISS_ID') : null;
const stamp = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', timeZone: 'Africa/Lagos' }).formatToParts(fixed);
const year = stamp.find((p) => p.type === 'year').value;
const month = stamp.find((p) => p.type === 'month').value;
const memberRoutes = testAuth ? [
  ['member-today', '/today'], ['member-close', '/today/close'], ['member-week', '/today/week'],
  ['member-goals', '/goals'], ['member-goals-year', '/goals/year'], ['member-goals-archive', '/goals/archive'],
  ['member-goals-new', '/goals/new'], ['member-goals-plan', '/goals/plan'],
  ['member-goals-review', `/goals/review/${year}-${month}-01`], ['member-goals-wrapped', `/goals/wrapped/${year}`],
  ...(goalId ? [['member-goal-edit', `/goals/${goalId}/edit`]] : []),
  ...(missId ? [['member-missed-note', `/today/item/${missId}`]] : []),
  ['member-community', '/community'], ['member-family-view', '/community?tab=family'],
  ['member-seasons-view', '/community?tab=seasons'], ['member-family', '/community/family'],
  ['member-community-new', '/community/new'], ['member-notifications', '/notifications'],
  ['member-grow', '/grow/quran'], ['member-quran-index', '/grow/quran/index'],
  ['member-quran-revision', '/grow/quran/revision'], ['member-quran-check', '/grow/quran/check'],
  ['member-learn', '/grow/learn'], ['member-money', '/grow/money'],
  ['member-donations', '/grow/money/donations'], ['member-money-budget', '/grow/money/budget'],
  ['member-money-plan', '/grow/money/plan'], ['member-money-goals', '/grow/money/goals'],
  ['member-you', '/you'], ['member-settings', '/you/settings'], ['member-membership', '/you/membership'],
  ['member-grace', '/you/grace'], ['member-pause', '/you/grace/pause'], ['member-comeback', '/you/grace/comeback'],
  ['member-certificates', '/you/certificates'], ['member-delete', '/you/delete'],
  ...Array.from({ length: 6 }, (_, i) => [`member-welcome-${i + 1}`, `/welcome/${i + 1}`]),
  ['member-welcome-whatsapp', '/welcome/whatsapp'], // WHATSAPP-LAST-STEP: after the manifesto, newcomers only
] : [];
const onlyWidths = process.env.LOOKS_WIDTHS?.split(',').map(Number);
const sizes = [[390, 844], [820, 1180], [1440, 900]].filter(([w]) => !onlyWidths || onlyWidths.includes(w));
const filter = process.env.LOOKS_ROUTE_FILTER ? new RegExp(process.env.LOOKS_ROUTE_FILTER) : /^/;
const output = path.resolve(process.env.LOOKS_OUTPUT ?? 'test-results/looks');
await mkdir(output, { recursive: true });

const browser = await chromium.launch({
  executablePath: process.env.LOOKS_CHROMIUM || undefined,
  // Compare complete paints on one raster thread. A baseline-only control showed
  // that parallel/partial raster could change rounded-edge pixels across captures.
  args: ['--no-sandbox', '--disable-gpu', '--disable-lcd-text', '--num-raster-threads=1', '--disable-partial-raster'],
});
const origins = new Set([ref.origin, candidate.origin, plainCandidate.origin, ...(localApi ? [localApi.origin] : [])]);
const statuses = [];
let picker;
let sharedSurfaces;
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
    const plain = group.getByRole('radio', { name: /^Plain/ });
    const dawn = group.getByRole('radio', { name: /^Dawn/ });
    const dusk = group.getByRole('radio', { name: /^Dusk/ });
    // Nothing chosen yet: Auto. Plain, once picked, stays after a reload.
    await expect(group.getByRole('radio', { name: /^Auto/ })).toBeChecked();
    await expect(page.locator('html')).toHaveAttribute('data-look', 'dusk');
    await plain.check();
    await expect(page.locator('html')).toHaveAttribute('data-look', 'plain');
    await page.reload();
    await expect(plain).toBeChecked();
    await expect(page.locator('html')).toHaveAttribute('data-look', 'plain');
    await plain.focus();
    await page.keyboard.press('ArrowRight');
    await expect(dawn).toBeChecked();
    await expect(dawn).toBeFocused();
    await expect(page.locator('html')).toHaveAttribute('data-look', 'dawn');
    await page.keyboard.press('ArrowRight');
    await expect(dusk).toBeFocused();
    await expect(dusk).toBeChecked();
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
    await page.clock.setFixedTime(new Date('2026-12-16T17:27:00Z'));
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await expect(page.locator('html')).toHaveAttribute('data-look', 'dawn');
    await page.clock.setFixedTime(new Date('2026-12-16T17:28:00Z'));
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await expect(page.locator('html')).toHaveAttribute('data-look', 'dusk');
    await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#141118');
    await page.goto(new URL('/about', candidate).href);
    await expect(page.locator('html')).toHaveAttribute('data-look', 'plain');
    await page.goto(new URL('/dev/quran/read?page=604', candidate).href);
    await page.evaluate(() => {
      localStorage.setItem('wmt.look', 'dusk');
      localStorage.setItem('wmt-reader-theme', 'sepia');
    });
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-look', 'dusk');
    await expect(page.locator('[data-theme="sepia"]')).toBeVisible();
    const readingPaper = page.locator('[data-reading-paper]').first();
    await expect(readingPaper).toHaveCSS('color', 'rgb(59, 47, 32)');
    await expect(page.getByRole('heading', { name: 'Mushaf' })).toHaveCSS('color', 'rgb(255, 255, 255)');
    await page.addInitScript(() => localStorage.setItem('wmt.look', 'dawn'));
    await page.goto(new URL('/dev/you/settings', plainCandidate).href);
    await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();
    await expect(page.getByRole('radiogroup', { name: 'Look' })).toHaveCount(0);
    await expect(page.locator('html')).toHaveAttribute('data-look', 'plain');
  } finally {
    await context.close();
  }
}

async function checkSharedSurfaces() {
  for (const [width, height] of sizes) {
    for (const look of ['plain', 'dawn', 'dusk']) {
      const context = await browser.newContext({
        viewport: { width, height }, reducedMotion: 'reduce', serviceWorkers: 'block',
      });
      try {
        await context.route('**/*', (route) =>
          origins.has(new URL(route.request().url()).origin) ? route.continue() : route.abort());
        await context.addInitScript((choice) => localStorage.setItem('wmt.look', choice), look);
        const page = await context.newPage();
        await page.clock.setFixedTime(fixed);
        await page.goto(new URL('/dev/today', candidate).href);
        const html = page.locator('html');
        await expect(html).toHaveAttribute('data-look', look);
        const help = page.getByRole('button', { name: /^About the (built-in|five) prayers$/ });
        await help.click();
        const sheet = page.getByRole('dialog', { name: /^the (built-in|five) prayers$/i });
        await expect(sheet).toBeVisible();
        const appearance = await sheet.evaluate((el) => {
          const css = getComputedStyle(el);
          return { base: css.backgroundColor, layer: css.backgroundImage,
            radius: css.getPropertyValue('--look-card-radius').trim(),
            scrim: getComputedStyle(el.parentElement).backgroundColor };
        });
        expect(appearance.radius).toBe(look === 'plain' ? '' : '14px');
        expect(appearance.base).toBe({
          plain: 'rgb(255, 255, 255)', dawn: 'rgb(246, 241, 232)', dusk: 'rgb(20, 17, 24)',
        }[look]);
        expect(appearance.layer === 'none').toBe(look === 'plain');
        if (look !== 'plain') expect(appearance.scrim).toMatch(/0\.55|\/ 0\.55/);
        await page.addScriptTag({ path: axePath });
        const violations = await page.evaluate(async () =>
          (await window.axe.run('[role="dialog"]', { runOnly: ['color-contrast'] })).violations);
        expect(violations).toHaveLength(0);
        await page.keyboard.press('Escape');
        await expect(sheet).toHaveCount(0);
        await expect(help).toBeFocused();
        for (const [path, sky] of [['quran', 'quran'], ['learn', 'grow'], ['money', 'grow']]) {
          await page.goto(new URL('/dev/' + path, candidate).href);
          await expect(html).toHaveAttribute('data-look-sky', sky);
          await expect(html).toHaveAttribute('data-look', look);
        }
      } finally {
        await context.close();
      }
    }
  }
}

async function assertSignedInScreen(page, pathname) {
  const route = new URL(pathname, 'http://localhost').pathname;
  if (route.startsWith('/welcome/')) {
    await expect(page.getByRole('img', { name: /^Step \d+ of \d+$/ })).toBeVisible();
  } else if (route === '/today/close') {
    await expect(page.getByRole('heading', { name: 'Close your day', exact: true })).toBeVisible();
  } else if (route === '/today/week') {
    await expect(page.getByRole('region', { name: 'Weekly story' })).toBeVisible();
  } else if (/^\/goals\/(?:new|[^/]+\/edit)$/.test(route)) {
    // Add and Edit goal are full-screen flows with no tab bar (GOAL-LOOK, #615).
    const title = route === '/goals/new' ? 'New goal' : 'Edit goal';
    await expect(page.getByRole('heading', { level: 1, name: title, exact: true })).toBeVisible();
  } else {
    // A configuration/error gate can keep the requested URL, but not this signed-in tab bar.
    await expect(page.getByRole('navigation', { name: 'Main', exact: true })).toBeVisible();
  }
}

/** Main and this branch both come here, so each check fits the Today before 22 Dec's new look and the one after. */
async function assertTodayPreviewState(page, url) {
  const { pathname, searchParams } = new URL(url, candidate);
  if (pathname !== '/dev/today') return;
  if (searchParams.has('new')) {
    await expect(page.getByText(/^Tomorrow('s plan$| · )/).first()).toBeVisible();
  }
  if (searchParams.has('overdue')) {
    await expect(page.getByRole('region', { name: 'Ticking is paused' })).toBeVisible();
  }
  if (searchParams.has('locked')) {
    await expect(page.getByRole('region', { name: /^How today closed$|to the .* lock$/ })).toBeVisible();
  }
  if (searchParams.has('long')) {
    await expect(page.getByText('Abdulrahmaniyyah-Oluwaseunfunmi', { exact: true }).first()).toBeVisible();
  }
}

async function capture({ origin, pathname, steps, label, expected, size, checkAxe, useSession }) {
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
    await page.addInitScript(({ theme, session }) => {
      localStorage.setItem('wmt.look', theme);
      if (session) {
        localStorage.setItem('wmt.remember_until', String(Date.now() + 86_400_000));
        localStorage.setItem('wmt-auth', session);
      }
      if (location.pathname === '/signin/code') {
        sessionStorage.setItem('wmt.signin.email', 'member@example.test');
        sessionStorage.setItem('wmt.signin.sent_at', String(Date.now()));
      }
    }, { theme: label, session: useSession ? syntheticSession : null });
    if (pathname.startsWith('/dev/quran/read')) {
      // Known on main (see the PR of the second half): with reduced motion, base.css gives every element a
      // 0.01ms transition, so the Mushaf can measure a line at its old size and stay too wide, on a random
      // few loads. No transitions here, on every side alike, so the comparison is of the two builds only.
      await page.addInitScript(() => document.addEventListener('DOMContentLoaded', () => {
        const still = document.createElement('style');
        still.textContent = '* { transition: none !important; }';
        document.head.append(still);
      }));
    }
    await page.goto(new URL(pathname, origin).href, { waitUntil: 'networkidle' });
    await page.locator('#root > *').first().waitFor({ state: 'visible', timeout: 10000 });
    await page.evaluate(async () => { await document.fonts.ready; });
    await page.waitForTimeout(150); // The Mushaf page scales its lines once its font has settled.
    const shown = await page.locator('html').getAttribute('data-look');
    if (expected !== null && shown !== expected) throw new Error(`Expected ${expected}, got ${shown}`);
    const routeActual = new URL(page.url()).pathname;
    if (pathname === '/dev/crash') await expect(page.getByRole('heading', { name: 'Sorry, something went wrong' })).toBeVisible();
    // The Qur'an index moved to /grow/quran/find; main still has the old address, and this branch sends it on (routes.tsx).
    const allowed = { '/grow/quran/index': '/grow/quran/find' }[new URL(pathname, origin).pathname];
    if (routeActual !== new URL(pathname, origin).pathname && routeActual !== allowed) throw new Error(`Unexpected redirect to ${routeActual}`);
    if (useSession) await assertSignedInScreen(page, pathname);
    else await assertTodayPreviewState(page, pathname);
    await runSteps(page, steps);
    // A certificate prints its own address, and the three local servers differ only by port.
    await page.evaluate(() => {
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (node.data.includes(location.host)) node.data = node.data.replaceAll(location.host, '127.0.0.1:5173');
      }
    });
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
    const unexpectedErrors = pathname === '/dev/crash'
      ? pageErrors.filter((error) => error !== 'A test crash (/dev/crash)') : pageErrors;
    return { png, violations, incomplete, horizontalScroll, pageErrors: unexpectedErrors };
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
  let maxChannelDelta = 0;
  const box = [one.info.width, one.info.height, -1, -1];
  for (let i = 0; i < one.data.length; i += 4) {
    let delta = 0;
    for (let c = 0; c < 4; c++) delta = Math.max(delta, Math.abs(one.data[i + c] - two.data[i + c]));
    if (!delta) continue;
    changedPixels++;
    maxChannelDelta = Math.max(maxChannelDelta, delta);
    const x = i / 4 % one.info.width;
    const y = Math.floor(i / 4 / one.info.width);
    box[0] = Math.min(box[0], x);
    box[1] = Math.min(box[1], y);
    box[2] = Math.max(box[2], x);
    box[3] = Math.max(box[3], y);
  }
  return changedPixels ? { changedPixels, maxChannelDelta, box } : { changedPixels };
}

try {
  const targets = [...routes, ...memberRoutes].filter(([slug]) => filter.test(slug));
  if (!targets.length) throw new Error('No routes matched the filter.');
  try {
    await checkPicker();
    picker = { passed: true };
  } catch (error) {
    picker = { passed: false, error: error.message };
  }
  console.log('Settings picker, persistence, Auto visibility and flag off:', JSON.stringify(picker));
  try {
    await checkSharedSurfaces();
    sharedSurfaces = { passed: true };
  } catch (error) {
    sharedSurfaces = { passed: false, error: error.message };
  }
  console.log('Shared sheet, card radius and Grow sky:', JSON.stringify(sharedSurfaces));
  await Promise.all(sizes.map(async (size) => {
    const [width] = size;
    for (const [slug, pathname, steps, onlyWidth] of targets) {
      if (onlyWidth && onlyWidth !== width) continue;
      const row = { slug, pathname, width, looks: {} };
      const useSession = slug.startsWith('member-');
      // Signed in, Today and Close your day count down on the local database's clock, which can't be pinned.
      // Start early in a minute, so every picture of them shows the same one.
      if (['member-today', 'member-close'].includes(slug) && new Date().getSeconds() > 25) {
        await new Promise((resolve) => setTimeout(resolve, 60_500 - (Date.now() % 60_000)));
      }
      try {
        const prior = await capture({ origin: ref, pathname, steps, label: 'plain', expected: null, size, checkAxe: true, useSession });
        row.baselineContrast = prior.violations;
        await writeFile(path.join(output, `${width}-${slug}-main.png`), prior.png);
        const plainOff = await capture({ origin: plainCandidate, pathname, steps, label: 'dusk', expected: 'plain', size, checkAxe: false, useSession });
        await writeFile(path.join(output, `${width}-${slug}-flag-off.png`), plainOff.png);
        row.plain = await countPixels(prior.png, plainOff.png);
        const captureBaselineControl = async () => {
          // Keep exact-pixel criteria. Save the independent baseline image alongside its result.
          const control = await capture({ origin: ref, pathname, steps, label: 'plain', expected: null, size, checkAxe: false, useSession });
          row.baselineRepeat = await countPixels(prior.png, control.png);
          await writeFile(path.join(output, `${width}-${slug}-main-repeat.png`), control.png);
        };
        if (row.plain.changedPixels !== 0) await captureBaselineControl();
        for (const label of ['plain', 'dawn', 'dusk']) {
          const expected = slug.endsWith('-excluded') ? 'plain' : label;
          const { png, ...result } = await capture({ origin: candidate, pathname, steps, label, expected, size, checkAxe: true, useSession });
          await writeFile(path.join(output, `${width}-${slug}-${label}.png`), png);
          row.looks[label] = result;
          if (label === 'plain') {
            row.enabledPlain = await countPixels(prior.png, png);
            if (row.enabledPlain.changedPixels !== 0 && !row.baselineRepeat
                && !['settings', 'member-settings'].includes(slug)) {
              await captureBaselineControl();
            }
          }
        }
      } catch (error) {
        row.error = error.message;
      }
      statuses.push(row);
      console.log(`${width} ${slug}: ${row.error || JSON.stringify(row.plain)}; contrast failures ${Object.values(row.looks).reduce((n, look) => n + look.violations.length, 0)}`);
      // Name each contrast failure, so the log alone says which text to fix.
      for (const [label, look] of Object.entries(row.looks)) {
        for (const item of look.violations) {
          console.log(`  ${width} ${slug} ${label}: ${item.target.join(' ')}: ${String(item.detail).replace(/\s+/g, ' ').slice(0, 300)}`);
        }
      }
    }
  }));
} finally {
  await browser.close();
  await writeFile(path.join(output, 'results.json'), JSON.stringify({ picker, sharedSurfaces, routes: statuses }, null, 2));
}
/** Why a page fails, so the log alone says it. */
const wrong = (row) => {
  if (row.error) return [row.error];
  const onPurpose = changedOnPurpose('pages', row.slug, undefined, undefined, row.width);
  const says = (changed) => (onPurpose ? 'listed as changed on purpose, but identical to main' : `not identical to main (${changed ?? 'another size'}) and not listed`);
  const out = [];
  if (!plainOk(row.plain?.changedPixels, onPurpose)) out.push('plain (off): ' + says(row.plain?.changedPixels));
  if (!['settings', 'member-settings'].includes(row.slug) && !plainOk(row.enabledPlain?.changedPixels, onPurpose)) out.push('plain: ' + says(row.enabledPlain?.changedPixels));
  for (const [label, look] of Object.entries(row.looks)) {
    if (look.horizontalScroll) out.push(label + ': wider than the screen');
    if (look.violations.length) out.push(`${label}: ${look.violations.length} contrast failures`);
    if (look.pageErrors.length) out.push(`${label}: page error ${look.pageErrors[0]}`);
  }
  return out;
};
if (!picker?.passed) console.log('NOT OK the look picker');
if (!sharedSurfaces?.passed) console.log('NOT OK the shared surfaces');
const failing = statuses.map((row) => [row, wrong(row)]).filter(([, why]) => why.length);
for (const [row, why] of failing) console.log(`NOT OK ${row.width} ${row.slug}: ${why.join('; ')}`);
if (!picker?.passed || !sharedSurfaces?.passed || failing.length) process.exitCode = 1;
