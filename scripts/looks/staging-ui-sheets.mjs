/**
 * UI-04, sheets and pop-ups (#27, 18 Dec): every sheet a member or an admin can open, in Dawn, Dusk and Plain at 390 px,
 * on a pull request's preview (staging Supabase, the looks on). It adds to staging-ui-check.mjs, which checks the pages
 * with nothing open. STAGING PREVIEWS ONLY: production's address and the production project are refused, and only the
 * synthetic test accounts sign in.
 *
 * NOTHING IS CHANGED ON STAGING. Every request that could write (anything but GET, HEAD, a sign-in refresh and the
 * read-only database functions listed below) is answered inside the browser and never sent; the table lists them.
 * A sheet that needs something the test member doesn't have (a missed day, a new belt, a voice note) gets it by changing
 * a read's answer inside the browser, again never on staging. Every sheet is closed with Escape or its own Cancel.
 *
 * For each sheet and look: a picture of the screen, that the sheet opened and closed, that every button in it can be
 * tapped (nothing, such as the tab bar, is drawn over it), that it isn't see-through, that it fits or scrolls, text that
 * is cut off, axe's colour contrast and the contrast of the pixels really behind its text.
 *
 *   BASE_URL=https://<branch>.wmt-v2.pages.dev PROJECT_REF=<staging> ADMIN_SESSION_FILE=... node scripts/looks/staging-ui-sheets.mjs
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
const api = `https://${ref}.supabase.co`;

async function account(file, pattern) {
  const text = await readFile(file, 'utf8');
  const session = JSON.parse(text);
  const claims = JSON.parse(Buffer.from(session.access_token.split('.')[1], 'base64url').toString());
  if (!pattern.test(session.user?.email ?? '') || !String(claims.iss ?? '').includes(ref) || claims.iss.includes(PRODUCTION_REF)) {
    throw new Error('Only a synthetic staging test account may be used');
  }
  return { session: text, id: claims.sub, aal: claims.aal };
}
const people = {
  member: await account(process.env.MEMBER_SESSION_FILE ?? 'e2e/.auth/session.json', /^qa-e2e(\+pr\d+)?@example\.test$/),
  admin: process.env.ADMIN_SESSION_FILE ? await account(process.env.ADMIN_SESSION_FILE, /^qa-uicheck\+\d+@example\.test$/) : null,
};
if (people.admin && people.admin.aal !== 'aal2') throw new Error('The admin session has not taken the second step');

/** Database functions that only read. Any other one is answered in the browser and never reaches staging. */
const READS = new Set([
  'admin_members', 'admin_payment_overview', 'family_space', 'feature_enabled', 'learn_plan', 'learn_today', 'month_recap',
  'my_belt', 'my_day', 'my_goal_progress', 'my_gratitude_streak', 'my_leave', 'my_missed_donations', 'my_money',
  'my_quran_progress', 'my_quran_reader', 'my_tomorrow', 'my_whatsapp', 'my_weekly_story', 'pardonable_days', 'pardons_to_review', 'quran_circle_week',
  'season_standings', 'slept_off_day', 'slept_off_state', 'space_voice_notes', 'tomorrow_actions', 'wrapped',
]);

const MISS_ID = '00000000-0000-4000-8000-00000000c0de';
const lagosDay = (offset) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lagos' }).format(new Date(Date.now() + offset * 86_400_000));
const later = () => new Date(Date.now() + 20 * 3_600_000).toISOString();
/** A missed day of the test member's own, shown only in this browser. */
const missItem = (url, me) => ({
  id: MISS_ID, space_id: /space_id=eq\.([^&]+)/.exec(url)?.[1] ?? seen.space, owner_id: me, member_id: me, day: lagosDay(-1),
  kind: 'reflection_note', due_at: later(), min_seconds: 120, amount_kobo: null, status: 'open', note: null,
  submitted_at: null, submitted_via: null, file_id: null,
});
const note = (over) => ({
  id: '00000000-0000-4000-8000-0000000a0d10', kind: 'reflection_note', seconds: 134, recorded_at: new Date().toISOString(),
  name: 'Test member', for_name: null, mine: true, ...over,
});

/**
 * Each sheet: who opens it, where, what read is changed in the browser (`answers`: a table or function → (real answer,
 * request) → answer), and how it opens.
 */
const sheets = [
  { name: 'tick', who: 'member', path: '/today', open: (p) => p.getByRole('checkbox', { checked: false, disabled: false }).first().click() },
  { name: 'tick-untick', who: 'member', path: '/today', note: 'the same sheet for a ticked action',
    answers: { 'rpc/my_day': (real) => untickFirst(real) },
    // Finished actions are folded under "N done" (TODAY-DONE), so the row opens first.
    open: async (p) => {
      const fold = p.getByRole('button', { name: /^\d+ done/ }).first();
      if (await fold.count() && (await fold.getAttribute('aria-expanded')) === 'false') await fold.click();
      await p.getByRole('checkbox', { checked: true, disabled: false }).first().click();
    } },
  { name: 'belt', who: 'member', path: '/today', once: ['rpc/my_belt'], answers: { 'rpc/my_belt': (real) => ({ ...(real ?? {}), belt: 'yellow', unseen: { belt: 'yellow', reached_at: new Date().toISOString() } }) },
    open: () => undefined },
  { name: 'help', who: 'member', path: '/today', open: (p) => p.getByRole('button', { name: /^About the (built-in|five) prayers$/ }).click() },
  { name: 'slept-off-today', who: 'member', path: '/today', answers: missed(),
    open: (p) => p.getByRole('button', { name: 'I slept off' }).first().click() },
  // Through Today first, so the made-up missed day knows the test member's Space.
  { name: 'missed-day-whatsapp', who: 'member', via: '/today', path: `/today/item/${MISS_ID}`, answers: missed(),
    open: (p) => p.getByRole('button', { name: 'I sent it on WhatsApp' }).click() },
  { name: 'voice-note-delete', who: 'member', path: '/community?tab=voices',
    answers: { 'rpc/space_voice_notes': (real) => ({ more: false, can_remove: false, ...(real ?? {}), notes: [note(), ...(real?.notes ?? [])] }) },
    open: async (p) => { await p.getByRole('button', { name: /^More options for your voice note/ }).first().click(); await p.getByRole('button', { name: /^Delete / }).first().click(); } },
  { name: 'report-problem', who: 'member', path: '/you/settings', open: (p) => p.getByRole('button', { name: 'Report a problem' }).click() },
  { name: 'sign-out-everywhere', who: 'member', path: '/you/settings', open: (p) => p.getByRole('button', { name: 'Sign out everywhere' }).click() },
  { name: 'quran-settings', who: 'member', path: '/grow/quran/read', note: 'the reader has no tab bar',
    open: (p) => p.getByRole('button', { name: 'Reading settings' }).click() },
  { name: 'voice-note-remove', who: 'admin', path: '/community?tab=voices',
    answers: { 'rpc/space_voice_notes': (real) => ({ more: false, ...(real ?? {}), can_remove: true, notes: [note({ id: '00000000-0000-4000-8000-0000000a0d11', mine: false, name: 'Another member' }), ...(real?.notes ?? [])] }) },
    open: (p) => p.getByRole('button', { name: /^Remove / }).first().click() },
  { name: 'sign-out-everywhere', who: 'admin', path: '/you/settings', open: (p) => p.getByRole('button', { name: 'Sign out everywhere' }).click() },
];

/** The reads that give the test member an open missed day, with "I slept off" and WhatsApp notes switched on. */
function missed() {
  return {
    miss_items: (real, url, accept) => {
      const item = missItem(url, me.current);
      if (url.includes(`id=eq.${MISS_ID}`)) return accept.includes('vnd.pgrst.object') ? item : [item];
      return url.includes('status=in.') ? [item, ...(Array.isArray(real) ? real : [])] : real;
    },
    'rpc/slept_off_state': (real) => ({ month: lagosDay(0).slice(0, 7), used: null, ...(real ?? {}), enabled: true, available: true }),
    space_settings: (real) => (Array.isArray(real) ? real.map((r) => ({ ...r, miss_notes_whatsapp: true })) : { ...(real ?? {}), miss_notes_whatsapp: true }),
  };
}
const me = { current: null };
/** The test member's Space, as the app's own requests name it. */
const seen = { space: null };

/** my_day with its first action shown as done, so the untick sheet can open. */
function untickFirst(real) {
  if (!real || typeof real !== 'object') return real;
  const copy = structuredClone(real);
  const list = Array.isArray(copy.tasks) ? copy.tasks : null;
  if (list?.length && !list.some((t) => t.done)) list[0].done = true;
  return copy;
}

const looks = (process.env.UI_LOOKS ?? 'dawn,dusk,plain').split(',');
const only = new RegExp(process.env.UI_SHEET_FILTER ?? '');
const output = path.resolve(process.env.UI_OUTPUT ?? 'test-results/ui-sheets');
await mkdir(output, { recursive: true });

/** What's wrong with the open sheet: buttons that can't be tapped, a see-through surface, cut-off text, no way to scroll. */
const inspect = (page) => page.evaluate(async () => {
  const out = [];
  const dialogs = [...document.querySelectorAll('[role="dialog"], [role="alertdialog"], dialog[open]')].filter((d) => d.checkVisibility());
  const sheet = dialogs.at(-1);
  if (!sheet) return ['no sheet is open'];
  const name = (el) => (el.getAttribute('aria-label') || el.textContent || el.tagName).trim().replace(/\s+/g, ' ').slice(0, 40);
  // Every button and link: scrolled into view inside the sheet, then is it the thing at its own centre?
  for (const control of sheet.querySelectorAll('button, a[href], input:not([type="hidden"]), textarea, select')) {
    if (!control.checkVisibility()) continue;
    control.scrollIntoView({ block: 'nearest', behavior: 'instant' });
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    const box = control.getBoundingClientRect();
    if (box.width < 1 || box.height < 1) continue;
    if (box.bottom > innerHeight + 1 || box.top < -1) { out.push(`"${name(control)}" can't be scrolled into view`); continue; }
    const top = document.elementFromPoint(box.x + box.width / 2, Math.min(innerHeight - 1, box.y + box.height / 2));
    if (!top || !(control.contains(top) || top.contains(control))) {
      const by = top?.closest('nav, header, [role="dialog"], button, a') ?? top;
      out.push(`"${name(control)}" is covered by ${by ? `${by.tagName.toLowerCase()} "${name(by)}"` : 'nothing it can reach'}`);
    }
  }
  // The surface: a sheet is a solid surface, never a see-through card.
  const solid = (el) => {
    const style = getComputedStyle(el);
    const alpha = Number(/rgba?\([^)]*?,\s*([\d.]+)\)$/.exec(style.backgroundColor)?.[1] ?? (style.backgroundColor === 'transparent' ? 0 : 1));
    return alpha >= 0.95 || (style.backgroundImage !== 'none' && !/rgba\([^)]*,\s*0?\.\d+\)/.test(style.backgroundImage));
  };
  const surface = sheet.tagName === 'DIALOG' || solid(sheet) ? sheet : [...sheet.children].find((c) => c.checkVisibility() && solid(c));
  if (!surface) out.push(`the sheet is see-through (${getComputedStyle(sheet).backgroundColor})`);
  // Taller than the screen with no way to scroll.
  for (let el = sheet; el && el !== document.body; el = el.parentElement) {
    const style = getComputedStyle(el);
    if (el.scrollHeight > el.clientHeight + 2 && /auto|scroll/.test(style.overflowY)) break;
    if (el === sheet && sheet.getBoundingClientRect().height > innerHeight + 1 && style.overflowY === 'hidden') out.push('the sheet is taller than the screen and doesn\'t scroll');
  }
  for (const el of sheet.querySelectorAll('*')) {
    if (el.closest('svg, [aria-hidden="true"]') || !el.checkVisibility()) continue;
    if (![...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent.trim())) continue;
    const style = getComputedStyle(el);
    const box = el.getBoundingClientRect();
    if (box.width <= 2 || box.height <= 2 || /inset\(50%\)/.test(style.clipPath)) continue;
    if (box.right > innerWidth + 1 || box.left < -1) out.push(`"${name(el)}" goes past the edge of the screen`);
    else if (style.overflowX !== 'visible' && el.scrollWidth > el.clientWidth + 1) out.push(`"${name(el)}" is cut off`);
  }
  return [...new Set(out)];
});

const browser = await launch();
const rows = [];
const latest = { member: people.member.session, admin: people.admin?.session };
async function visit(sheet, look) {
  const who = people[sheet.who];
  me.current = who.id;
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true, reducedMotion: 'reduce',
    timezoneId: 'Africa/Lagos', locale: 'en-NG', bypassCSP: true,
    // Shares and downloads stay in the browser.
    acceptDownloads: false,
  });
  // The app's worker would answer requests out of reach of page.route.
  await ctx.route('**/sw.js', (route) => route.fulfill({ status: 404, body: '' }));
  const page = await ctx.newPage();
  const row = { who: sheet.who, look, name: sheet.name, path: sheet.path, problems: [], held: [], changed: [], native: [] };
  const errors = [];
  let stage = 'open it';
  page.on('pageerror', (error) => errors.push(error.message.split('\n')[0]));
  // A confirm() the browser draws: not the looks' to style. Say so, and answer Cancel.
  page.on('dialog', (d) => { row.native.push(`${d.type()}: ${d.message().slice(0, 60)}`); void d.dismiss(); });
  await page.route('**/*', async (route) => {
    const request = route.request();
    const url = request.url();
    const method = request.method();
    const ours = url.startsWith(api);
    const rpc = ours ? /\/rest\/v1\/rpc\/([a-z0-9_]+)/.exec(url)?.[1] : undefined;
    const table = ours ? /\/rest\/v1\/([a-z0-9_]+)/.exec(url)?.[1] : undefined;
    const refresh = ours && /\/auth\/v1\/token\?grant_type=refresh_token/.test(url);
    const reads = ['GET', 'HEAD', 'OPTIONS'].includes(method) || refresh || (rpc && READS.has(rpc));
    if (!reads) {
      // Never sent: staging stays as it was. Error reports to Sentry are held too, but not listed.
      if (!url.includes('/envelope/')) row.held.push(`${method} ${rpc ? `rpc/${rpc}` : new URL(url).pathname}`);
      return route.fulfill({ status: rpc ? 200 : 204, contentType: 'application/json', body: rpc ? 'null' : '' });
    }
    const space = /[?&]space_id=eq\.([0-9a-f-]{36})/.exec(url)?.[1] ?? (rpc ? /"p_space":"([0-9a-f-]{36})"/.exec(request.postData() ?? '')?.[1] : undefined);
    if (space) seen.space = space;
    const key = rpc ? `rpc/${rpc}` : table;
    // A changed answer given once (the belt): after it, staging's own answer, as when a member has seen it.
    const change = sheet.once?.includes(key) && row.changed.includes(key) ? undefined : sheet.answers?.[key];
    if (!ours || !change || method === 'OPTIONS') return route.continue();
    const response = await route.fetch();
    const real = await response.json().catch(() => null);
    const answer = change(real, url, request.headers().accept ?? '');
    row.changed.push(key);
    return route.fulfill({ response, contentType: 'application/json', body: JSON.stringify(answer) });
  });
  await page.addInitScript(([session, choice]) => {
    localStorage.setItem('wmt.remember_until', String(Date.now() + 86_400_000));
    localStorage.setItem('wmt-auth', session);
    localStorage.setItem('wmt.look', choice);
    // The phone's own share sheet isn't the app's to draw: answer it here and say so.
    Object.defineProperty(navigator, 'share', { configurable: true, value: async () => { window.__shared = true; } });
    Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => true });
  }, [latest[sheet.who], look]);
  try {
    await page.goto(new URL(sheet.via ?? sheet.path, base).href, { waitUntil: 'domcontentloaded', timeout: 45_000 });
    if (sheet.via) {
      // Then on inside the app, as a tap would, so the sign-in isn't loaded again from the start.
      await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => undefined);
      await page.evaluate((to) => { history.pushState({}, '', to); dispatchEvent(new PopStateEvent('popstate')); }, sheet.path);
    }
    await page.locator('h1, [role="alert"], [role="dialog"]').first().waitFor({ timeout: 25_000 });
    await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => undefined);
    row.shown = await page.locator('html').getAttribute('data-look');
    if (row.shown !== look && !(look === 'plain' && row.shown === null)) row.problems.push(`shows ${row.shown ?? 'no look'}`);
    await sheet.open(page);
    const open = page.locator('[role="dialog"]:visible, [role="alertdialog"]:visible, dialog[open]').last();
    await open.waitFor({ timeout: 10_000 });
    await page.waitForTimeout(500);
    row.title = (await open.locator('h1, h2').first().textContent({ timeout: 2_000 }).catch(() => ''))?.trim();
    row.file = `${sheet.who}-${look}-${sheet.name}.png`;
    await page.screenshot({ path: path.join(output, row.file), animations: 'disabled' });
    stage = 'check it';
    row.problems.push(...(await inspect(page)));
    const over = await sideways(page);
    if (over > 1) row.problems.push(`scrolls sideways by ${over} px`);
    const marks = await axe(page).catch((error) => [`axe could not run: ${error.message.split('\n')[0]}`]);
    row.problems.push(...marks.map((m) => `contrast (axe): ${m}`));
    const pixels = await painted(page);
    if (!pixels.read) row.problems.push('could read no text in the sheet');
    row.problems.push(...pixels.low.map((m) => `contrast (pixels): ${m}`));
    // Close it the way a member would, without saying yes to anything.
    stage = 'close it';
    await page.keyboard.press('Escape');
    // Give a closing sheet its moment before deciding Escape didn't close it.
    await open.waitFor({ state: 'hidden', timeout: 2_000 }).catch(() => undefined);
    if (await open.isVisible().catch(() => false)) {
      const cancel = open.getByRole('button', { name: /^(Cancel|Not yet|No|Close|Done|Got it|Keep it|Alhamdulillah)$/ }).last();
      if (await cancel.count()) await cancel.click({ timeout: 5_000 }); else row.problems.push("Escape didn't close it and there's no Cancel");
    }
    if (await open.isVisible().catch(() => false)) row.problems.push("it didn't close");
    const now = await page.evaluate(() => localStorage.getItem('wmt-auth'));
    if (now && JSON.parse(now).refresh_token) latest[sheet.who] = now;
  } catch (error) {
    row.problems.push(`could not ${stage}: ${error.message.split('\n')[0]}`);
    await page.screenshot({ path: path.join(output, `${sheet.who}-${look}-${sheet.name}-failed.png`) }).catch(() => undefined);
  } finally {
    await ctx.close();
  }
  row.problems.push(...[...new Set(errors)].map((e) => `page error: ${e}`));
  row.held = [...new Set(row.held)];
  row.changed = [...new Set(row.changed)];
  rows.push(row);
  console.log(`${sheet.who} ${look} ${sheet.name}: ${row.problems.length ? row.problems.join('; ') : 'fine'}${row.held.length ? ` (not sent: ${row.held.join(', ')})` : ''}`);
}

for (const look of looks) {
  for (const sheet of sheets) {
    if (!people[sheet.who] || !only.test(`${sheet.who}-${sheet.name}`)) continue;
    await visit(sheet, look);
  }
}
await browser.close();

await writeFile(path.join(output, 'results.json'), JSON.stringify({ base: base.origin, at: new Date().toISOString(), rows }, null, 2));
const cell = (list) => list.map((p) => p.replace(/\|/g, '/')).join('<br>') || '';
const lines = [
  `### Sheets and pop-ups at 390 px on ${base.hostname}`, '',
  `${rows.length} sheets opened, ${rows.filter((r) => r.problems.length).length} with something to look at. Nothing was sent to staging except reads: "Not sent" lists what the page tried to write.`, '',
  '| Who | Look | Sheet | Title | To look at | Changed in the browser | Not sent |', '| --- | --- | --- | --- | --- | --- | --- |',
  ...rows.map((r) => `| ${r.who} | ${r.look} | ${r.name} | ${r.title ?? ''} | ${cell(r.problems) || 'fine'} | ${r.changed.join(', ')} | ${r.held.join(', ')} |`),
];
await writeFile(path.join(output, 'summary.md'), lines.join('\n') + '\n');
console.log(`Done: ${rows.length} sheets, ${rows.filter((r) => r.problems.length).length} to look at.`);
