/**
 * UI check on staging (#27, 18 Dec): every page at 390 px as a member and as an admin, in Dawn, Dusk, Plain and Auto, on a
 * pull request's preview (staging Supabase, the looks on). STAGING PREVIEWS ONLY: production's address and the
 * production project are refused. Signed in as synthetic test accounts (e2e/setup-member.mjs and
 * scripts/looks/staging-ui-admin.mjs). It only looks: nothing is pressed that changes anything.
 *
 * For each page and look: a full-page picture, which look the page showed, axe's colour contrast, the contrast of the
 * pixels really behind each piece of text (photos and the sky included), sideways scroll, and text that is cut off.
 * Pictures and tables go to test-results/ui-check. Auto uses the real clock, so it shows Dusk only at night (the
 * table says what it showed).
 *
 *   BASE_URL=https://<branch>.wmt-v2.pages.dev PROJECT_REF=<staging> ADMIN_SESSION_FILE=... node scripts/looks/staging-ui-check.mjs
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { axe, launch, painted, sideways } from './states/harness.mjs';

const PRODUCTION_REF = 'hnrqxljywcecfucvtyrh';
const base = new URL(process.env.BASE_URL ?? '');
const label = base.hostname.split('.')[0];
if (base.protocol !== 'https:' || !/^[a-z0-9-]+\.wmt-v2\.pages\.dev$/.test(base.hostname) || ['main', 'release-candidate', 'www'].includes(label)) {
  throw new Error('BASE_URL must be a pull request preview, https://<branch>.wmt-v2.pages.dev (never production)');
}
const ref = process.env.PROJECT_REF ?? '';
if (!ref || ref === PRODUCTION_REF) throw new Error('PROJECT_REF must be the staging project');

async function account(file, pattern) {
  const text = await readFile(file, 'utf8');
  const session = JSON.parse(text);
  const claims = JSON.parse(Buffer.from(session.access_token.split('.')[1], 'base64url').toString());
  if (!pattern.test(session.user?.email ?? '') || !String(claims.iss ?? '').includes(ref) || claims.iss.includes(PRODUCTION_REF)) {
    throw new Error('Only a synthetic staging test account may be used');
  }
  return { session: text, aal: claims.aal };
}
const people = {
  member: await account(process.env.MEMBER_SESSION_FILE ?? 'e2e/.auth/session.json', /^qa-e2e(\+pr\d+)?@example\.test$/),
  admin: process.env.ADMIN_SESSION_FILE ? await account(process.env.ADMIN_SESSION_FILE, /^qa-uicheck\+\d+@example\.test$/) : null,
};
if (people.admin && people.admin.aal !== 'aal2') throw new Error('The admin session has not taken the second step');

const lagos = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', timeZone: 'Africa/Lagos' }).formatToParts(new Date());
const year = lagos.find((p) => p.type === 'year').value;
const month = lagos.find((p) => p.type === 'month').value;
const memberPages = [
  ['today', '/today'], ['today-week', '/today/week'], ['today-close', '/today/close'], ['notifications', '/notifications'],
  ['goals', '/goals'], ['goals-year', '/goals/year'], ['goals-archive', '/goals/archive'], ['goals-new', '/goals/new'],
  ['goals-plan', '/goals/plan'], ['goals-review', `/goals/review/${year}-${month}-01`], ['goals-wrapped', `/goals/wrapped/${year}`],
  ['community', '/community'], ['community-family-tab', '/community?tab=family'], ['community-seasons-tab', '/community?tab=seasons'],
  ['community-family', '/community/family'], ['community-new', '/community/new'],
  ['grow', '/grow'], ['quran', '/grow/quran'], ['quran-read', '/grow/quran/read'], ['quran-index', '/grow/quran/find'],
  ['quran-revision', '/grow/quran/revision'], ['quran-check', '/grow/quran/check'], ['quran-memorise', '/grow/quran/memorise'],
  ['quran-focus', '/grow/quran/focus'], ['learn', '/grow/learn'], ['money', '/grow/money'], ['money-donations', '/grow/money/donations'],
  ['money-budget', '/grow/money/budget'], ['money-plan', '/grow/money/plan'], ['money-goals', '/grow/money/goals'],
  ['you', '/you'], ['settings', '/you/settings'], ['manifesto', '/you/manifesto'], ['membership', '/you/membership'],
  ['certificates', '/you/certificates'], ['medals', '/you/medals'], ['grace', '/you/grace'], ['grace-pause', '/you/grace/pause'],
  ['grace-comeback', '/you/grace/comeback'], ['delete', '/you/delete'], ['not-found', '/not-a-page'],
];
const adminPages = [
  ['today', '/today'], ['you', '/you'], ['settings', '/you/settings'],
  ['admin-members', '/admin/members'], ['admin-families', '/admin/families'], ['admin-missed-days', '/admin/missed-days'],
  ['admin-extensions', '/admin/extensions'], ['admin-free-days', '/admin/free-days'], ['admin-slept-off', '/admin/slept-off'],
  ['admin-problems', '/admin/problems'], ['admin-payments', '/admin/payments'],
];
const looks = (process.env.UI_LOOKS ?? 'dawn,dusk,plain,auto').split(',').map((l) => l.trim());
if (!looks.length || looks.some((l) => !['dawn', 'dusk', 'plain', 'auto'].includes(l))) throw new Error(`UI_LOOKS: unknown look in "${looks}"`);
// UI-AUTO: on the run after Maghrib, Auto must show Dusk (and Dawn by day). "any" checks nothing.
const autoExpect = process.env.UI_AUTO_EXPECT ?? 'any';
if (!['any', 'dawn', 'dusk'].includes(autoExpect)) throw new Error(`UI_AUTO_EXPECT: "${autoExpect}" is not any, dawn or dusk`);
const only = new RegExp(process.env.UI_PAGE_FILTER ?? '');
const output = path.resolve(process.env.UI_OUTPUT ?? 'test-results/ui-check');
await mkdir(output, { recursive: true });

/** Text a box cuts off: wider than its box with the overflow hidden, or ending in an ellipsis. */
const cutOff = (page) => page.evaluate(() => {
  const out = [];
  for (const el of document.querySelectorAll('body *')) {
    if (el.closest('svg, [aria-hidden="true"], [hidden]') || !el.checkVisibility()) continue;
    const own = [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent.trim());
    if (!own) continue;
    const style = getComputedStyle(el);
    const text = el.textContent.trim().replace(/\s+/g, ' ').slice(0, 50);
    const box = el.getBoundingClientRect();
    // Text kept for screen readers only (a 1 px box, clipped away) is never seen, so it can't be cut off.
    if (box.width <= 2 || box.height <= 2 || /inset\(50%\)/.test(style.clipPath) || style.clip === 'rect(0px, 0px, 0px, 0px)') continue;
    // A row that scrolls sideways (the Community tabs) hides its end on purpose: say it once for the row.
    let scroller = null;
    for (let up = el.parentElement; up && up !== document.body; up = up.parentElement) {
      const o = getComputedStyle(up).overflowX;
      if ((o === 'auto' || o === 'scroll') && up.scrollWidth > up.clientWidth + 1) { scroller = up; break; }
    }
    const past = box.width && (box.right > innerWidth + 1 || box.left < -1);
    if (past && scroller) {
      const name = scroller.getAttribute('aria-label') || scroller.textContent.trim().replace(/\s+/g, ' ').slice(0, 30);
      out.push(`the row "${name}…" scrolls sideways, its end hidden past the edge`);
    } else if (past) out.push(`"${text}" goes past the edge of the screen`);
    else if (style.overflowX !== 'visible' && el.scrollWidth > el.clientWidth + 1) out.push(`"${text}" is cut off${style.textOverflow === 'ellipsis' ? ' (…)' : ''}`);
    else if (style.overflowY !== 'visible' && el.scrollHeight > el.clientHeight + 2 && style.webkitLineClamp !== 'none') out.push(`"${text}" is cut off after ${style.webkitLineClamp} lines`);
  }
  return [...new Set(out)];
});

/** How long one page may take to measure before it's "could not check". */
const PAGE_LIMIT_MS = 2 * 60_000;
const browser = await launch();
const rows = [];
const latest = { member: people.member?.session, admin: people.admin?.session };
async function visit(who, look, name, pathname) {
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true, reducedMotion: 'reduce',
    timezoneId: 'Africa/Lagos', locale: 'en-NG',
    // axe is added as a script, which the app's CSP would refuse; the app's own worker stays on, as on a phone.
    bypassCSP: true,
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message.split('\n')[0]));
  // A refresh turns the session over: each page starts from the newest one, so an old refresh token is never reused.
  await page.addInitScript(([session, choice]) => {
    localStorage.setItem('wmt.remember_until', String(Date.now() + 86_400_000));
    localStorage.setItem('wmt-auth', session);
    localStorage.setItem('wmt.look', choice);
  }, [latest[who], look]);
  const row = { who, look, name, pathname, problems: [] };
  // One page can't hold up the whole run (Reviewer, #830 25 Dec 19:57: admin-members once took over 30 minutes on staging's
  // made-up members): after 2 minutes it's "could not check", and the run goes on.
  let timer;
  const limit = new Promise((_, refuse) => { timer = setTimeout(() => refuse(new Error('still measuring after 2 minutes')), PAGE_LIMIT_MS); });
  try {
    await Promise.race([measure(), limit]);
  } catch (error) {
    row.problems.push(`could not check: ${error.message.split('\n')[0]}`);
  } finally {
    clearTimeout(timer);
    await ctx.close().catch(() => undefined);
  }
  rows.push(row);
  console.log(`${who} ${look} ${name}: ${row.problems.length ? row.problems.length + ' to look at' : 'fine'}${look === 'auto' ? ` (Auto showed ${row.shown})` : ''}`);

  async function measure() {
    await page.goto(new URL(pathname, base).href, { waitUntil: 'domcontentloaded', timeout: 45_000 });
    await page.locator('h1, [role="alert"]').first().waitFor({ timeout: 25_000 }).catch(() => row.problems.push('no heading after 25 s'));
    await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => undefined);
    await page.waitForTimeout(600);
    row.landed = new URL(page.url()).pathname;
    row.shown = await page.locator('html').getAttribute('data-look');
    row.heading = (await page.locator('h1').first().textContent({ timeout: 2_000 }).catch(() => null))?.trim() ?? null;
    if (/^(Not connected|Sign in|(Sorry, )?something went wrong)/i.test(row.heading ?? '')) row.problems.push(`shows "${row.heading}"`);
    if (row.landed !== pathname.split('?')[0]) row.problems.push(`sent to ${row.landed}`);
    if (look !== 'auto' && row.shown !== look) row.problems.push(`shows ${row.shown ?? 'no look'}`);
    if (look === 'auto' && autoExpect !== 'any' && row.shown !== autoExpect) row.problems.push(`Auto shows ${row.shown ?? 'no look'}, not ${autoExpect}`);
    if (await page.getByText('Unexpected Application Error!').count()) row.problems.push('the page crashed');
    const over = await sideways(page);
    if (over > 1) row.problems.push(`scrolls sideways by ${over} px`);
    row.problems.push(...(await cutOff(page)));
    const marks = await axe(page).catch((error) => [`axe could not run: ${error.message.split('\n')[0]}`]);
    row.problems.push(...marks.map((m) => `contrast (axe): ${m}`));
    const height = await page.evaluate(() => document.documentElement.scrollHeight);
    const low = new Set();
    for (let y = 0; y < height; y += 700) {
      await page.evaluate((top) => window.scrollTo({ top, behavior: 'instant' }), y);
      await page.waitForTimeout(120);
      for (const line of (await painted(page)).low) low.add(line);
    }
    row.problems.push(...[...low].map((m) => `contrast (pixels): ${m}`));
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    await page.waitForTimeout(150);
    row.file = `${who}-${look}-${name}.png`;
    await page.screenshot({ path: path.join(output, row.file), fullPage: true, animations: 'disabled',
      style: ':has(> nav[aria-label="Main"]){position:static !important}' });
    if (name === 'quran-read') {
      // The printed page up close (UI-03): what each word of its first lines is, in which font, and where it sits.
      row.detail = `${who}-${look}-${name}-detail`;
      const words = await page.evaluate(() => [...document.querySelectorAll('[data-line]')].slice(0, 4).map((line) => ({
        line: line.getAttribute('data-line'),
        printed: line.closest('[data-text]') ? 'text' : 'glyphs',
        font: getComputedStyle(line).fontFamily,
        words: [...line.children].map((w) => {
          const box = w.getBoundingClientRect();
          return { key: w.getAttribute('data-key'), end: w.hasAttribute('data-ayah-end'),
            codes: [...w.textContent].map((c) => c.codePointAt(0).toString(16)).join(' '),
            box: [box.left, box.top, box.width, box.height].map(Math.round) };
        }),
      })));
      await writeFile(path.join(output, `${row.detail}.json`), JSON.stringify(words, null, 2));
      // Lines 1 to 4 as a 1x, 2x and 3x screen draws them, each with the page's own text rendering and with the
      // browser's default ("-auto"), so one run shows a marker's shape before and after UI-03a.
      const cdp = await ctx.newCDPSession(page);
      for (const scale of [1, 2, 3]) {
        await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: scale, mobile: true });
        await page.waitForTimeout(400);
        const top = await page.locator('[data-line="1"]').first().boundingBox().catch(() => null);
        const fourth = await page.locator('[data-line="4"]').first().boundingBox().catch(() => null);
        if (!top || !fourth) break;
        const clip = { x: 0, y: top.y - 8, width: 390, height: fourth.y + fourth.height - top.y + 16 };
        await page.screenshot({ path: path.join(output, `${row.detail}-${scale}x.png`), scale: 'device', clip });
        await page.screenshot({ path: path.join(output, `${row.detail}-${scale}x-auto.png`), scale: 'device', clip,
          style: '[data-line], [data-line] * { text-rendering: auto !important }' });
      }
    }
    row.problems.push(...errors.map((e) => `page error: ${e}`));
    const now = await page.evaluate(() => localStorage.getItem('wmt-auth'));
    if (now && JSON.parse(now).refresh_token) latest[who] = now;
  }
}

for (const [who, pages] of [['member', memberPages], ['admin', adminPages]]) {
  if (!latest[who]) { console.log(`No ${who} session: skipped.`); continue; }
  for (const look of looks) for (const [name, pathname] of pages) if (only.test(`${who}-${name}`)) await visit(who, look, name, pathname);
}
await browser.close();

await writeFile(path.join(output, 'results.json'), JSON.stringify({ base: base.origin, at: new Date().toISOString(), rows }, null, 2));
const autoShown = [...new Set(rows.filter((r) => r.look === 'auto').map((r) => r.shown))].join(', ') || 'not run';
const lines = [
  `### UI check at 390 px on ${base.hostname}`, '',
  `${rows.length} pages checked, ${rows.filter((r) => r.problems.length).length} with something to look at. Auto showed: ${autoShown}.`, '',
  '| Who | Look | Page | To look at |', '| --- | --- | --- | --- |',
  ...rows.filter((r) => r.problems.length).map((r) => `| ${r.who} | ${r.look} | ${r.pathname} | ${r.problems.map((p) => p.replace(/\|/g, '/')).join('<br>')} |`),
];
await writeFile(path.join(output, 'summary.md'), lines.join('\n') + '\n');
console.log(`Done: ${rows.length} pages. Auto showed: ${autoShown}.`);
