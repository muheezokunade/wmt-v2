/**
 * Regression walk (#27, Reviewer 18 Dec): after the day's merges, the switched-off features must be out of sight and
 * out of reach for a synthetic member and a synthetic admin at 390 px. The features are platform plans (MT-04), owner
 * payouts (MT-03), a Space's own address (MT-08), WhatsApp reminders (MT-07) and the merch store (G-05b).
 *
 * STAGING ONLY: a pull request preview on staging Supabase, with synthetic accounts. Production's project and addresses
 * are refused. It only looks and asks. Every call it makes is one the feature refuses while switched off, so nothing
 * is bought, sent, saved or deleted.
 *
 * It checks:
 *   1. Staging's switches are off.
 *   2. The member's and the admin's own screens have no link to these features and no words about them.
 *   3. Typing a feature's address directly shows nothing usable.
 *   4. Each feature's database calls refuse, or answer "off".
 *   5. Each Worker endpoint refuses, and a <slug>.wemovetomorrow.com origin is not let in.
 *
 * Results go to test-results/regression-walk (summary.md, results.json and a picture of each address at 390 px). It
 * exits 1 if anything leaks.
 *
 *   BASE_URL=https://<branch>.wmt-v2.pages.dev PROJECT_REF=<staging> SUPABASE_URL=... SUPABASE_ANON_KEY=...
 *   SUPABASE_SERVICE_KEY=... ADMIN_SESSION_FILE=... node scripts/staging/regression-walk.mjs
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { launch } from '../looks/states/harness.mjs';

const PRODUCTION_REF = 'hnrqxljywcecfucvtyrh';
const base = new URL(process.env.BASE_URL ?? '');
const label = base.hostname.split('.')[0];
if (base.protocol !== 'https:' || !/^[a-z0-9-]+\.wmt-v2\.pages\.dev$/.test(base.hostname) || ['main', 'release-candidate', 'www'].includes(label)) {
  throw new Error('BASE_URL must be a pull request preview, https://<branch>.wmt-v2.pages.dev (never production)');
}
const ref = process.env.PROJECT_REF ?? '';
if (!ref || ref === PRODUCTION_REF) throw new Error('PROJECT_REF must be the staging project');
const supabase = process.env.SUPABASE_URL ?? '';
if (supabase !== `https://${ref}.supabase.co`) throw new Error('SUPABASE_URL must be the staging project');
const anonKey = process.env.SUPABASE_ANON_KEY ?? '';
const serviceKey = process.env.SUPABASE_SERVICE_KEY ?? '';
const workers = (process.env.WORKERS_SUB ?? 'muheezadedejiokunade');
const workerUrl = (name) => `https://wmt-${name}-staging.${workers}.workers.dev`;

async function account(file, pattern) {
  const text = await readFile(file, 'utf8');
  const session = JSON.parse(text);
  const claims = JSON.parse(Buffer.from(session.access_token.split('.')[1], 'base64url').toString());
  if (!pattern.test(session.user?.email ?? '') || !String(claims.iss ?? '').includes(ref) || claims.iss.includes(PRODUCTION_REF)) {
    throw new Error('Only a synthetic staging test account may be used');
  }
  return { text, token: session.access_token, email: session.user.email };
}
const people = {
  member: await account(process.env.MEMBER_SESSION_FILE ?? 'e2e/.auth/session.json', /^qa-e2e(\+pr\d+)?@example\.test$/),
  admin: await account(process.env.ADMIN_SESSION_FILE ?? '', /^qa-uicheck\+\d+@example\.test$/),
};

const output = path.resolve(process.env.WALK_OUTPUT ?? 'test-results/regression-walk');
await mkdir(output, { recursive: true });
/** @type {{ area: string, who: string, check: string, ok: boolean, saw: string }[]} */
const results = [];
const note = (area, who, check, ok, saw) => {
  results.push({ area, who, check, ok, saw: String(saw).replace(/\s+/g, ' ').slice(0, 220) });
  console.log(`${ok ? 'ok  ' : 'LEAK'} [${area}] ${who}: ${check} -> ${String(saw).slice(0, 160)}`);
};

// 1. Staging's switches ---------------------------------------------------------------------------------------------
const flags = await (await fetch(`${supabase}/rest/v1/platform_flags?select=key,enabled`, {
  headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` },
})).json();
for (const [key, area] of [['platform_plans', 'Platform plans'], ['owner_payouts', 'Payouts'], ['whatsapp_messages', 'WhatsApp'], ['merch_store', 'Merch store']]) {
  const row = Array.isArray(flags) ? flags.find((f) => f.key === key) : null;
  note(area, 'staging', `switch ${key} is off`, row?.enabled === false, row ? `enabled=${row.enabled}` : 'no row');
}

// 2 and 3. Screens at 390 px ----------------------------------------------------------------------------------------
/** Words that only these features use (checked on each signed-in screen, whatever its look). */
const WORDS = /\bmerch\b|\bthe store\b|\bstore\b(?! *your)|\bshop\b|payouts?\b|paid out|bank account|whatsapp reminders|reminders on whatsapp|send me a code|platform plan|wemovetomorrow\.com|space's (own )?address/i;
const LINKS = /^\/(dev\/)?(store|admin\/store|admin\/payouts|you\/whatsapp)(\/|$|\?)/;
const ownScreens = {
  member: ['/today', '/goals', '/community', '/grow', '/you', '/you/settings', '/you/membership'],
  admin: ['/today', '/you', '/you/settings', '/admin/members', '/admin/payments', '/admin/problems'],
};
/** Addresses typed directly, and what would count as usable there. */
const direct = [
  ['Merch store', '/store'], ['Merch store', '/store/bag'], ['Merch store', '/store/tote-bag'], ['Merch store', '/store/order/WMT-TEST1'],
  ['Merch store', '/admin/store'], ['Merch store', '/dev/store'], ['Payouts', '/admin/payouts'], ['WhatsApp', '/you/whatsapp'],
  ['WhatsApp', '/dev/you/settings'], ['Platform plans', '/admin/plans'], ['Platform plans', '/platform'],
];
const USABLE = /add to (the )?bag|checkout|pay ₦|₦ ?\d[\d,]* *(each)?|order (status|code)|\bin stock\b|out of stock|\bstock left\b|products?\b|bank account|request (a )?payout|send me a code|your number|platform plan/i;

const browser = await launch();
for (const who of ['member', 'admin']) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  await page.addInitScript((session) => {
    localStorage.setItem('wmt.remember_until', String(Date.now() + 86_400_000));
    if (!localStorage.getItem('wmt-auth')) localStorage.setItem('wmt-auth', session);
  }, people[who].text);
  const visit = async (pathname) => {
    await page.goto(new URL(pathname, base).href, { waitUntil: 'domcontentloaded', timeout: 45_000 });
    await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {});
    await page.waitForTimeout(800);
    return page.evaluate(() => ({
      url: location.pathname + location.search,
      text: document.body.innerText,
      // The page's own header (title and subline) names the page; it offers nothing to use.
      header: [...document.querySelectorAll('header')].map((h) => h.innerText).join('\n'),
      links: [...document.querySelectorAll('a[href]')].map((a) => a.getAttribute('href')),
    }));
  };
  for (const pathname of ownScreens[who]) {
    const seen = await visit(pathname);
    const words = seen.text.split('\n').filter((line) => WORDS.test(line));
    const links = seen.links.filter((href) => LINKS.test(href ?? ''));
    note('Menus and screens', who, `${pathname}: no link to a switched-off feature`, links.length === 0, links.join(' ') || 'none');
    note('Menus and screens', who, `${pathname}: no words about one`, words.length === 0, words.join(' | ') || 'none');
  }
  for (const [area, pathname] of direct) {
    const seen = await visit(pathname);
    const name = `${who}-${pathname.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '')}.png`;
    await page.screenshot({ path: path.join(output, name), fullPage: true });
    const headerLines = new Set(seen.header.split('\n').map((line) => line.trim()));
    const usable = seen.text.split('\n').filter((line) => USABLE.test(line) && !headerLines.has(line.trim()));
    const where = seen.url === pathname ? '' : `(went to ${seen.url}) `;
    const saw = where + (usable.join(' | ') || seen.text.split('\n').filter(Boolean).slice(0, 3).join(' | '));
    // DEV-PROD (#540): /dev sample pages are in previews (like this one) by design, with made-up data and no server, and
    // never in a production build (deploy refuses one with a /dev page). So here they're reported, not counted.
    if (pathname.startsWith('/dev/')) note(area, who, `${pathname} is a preview-only sample page (reported only)`, true, saw);
    else note(area, who, `typing ${pathname} shows nothing usable`, usable.length === 0, saw);
  }
  await ctx.close();
}
await browser.close();

// 4. Database calls, as each account (the anon key and the person's own sign-in) ---------------------------------------
async function rpc(who, fn, args) {
  const response = await fetch(`${supabase}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { apikey: anonKey, Authorization: `Bearer ${who === 'anon' ? anonKey : people[who].token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(args),
  });
  const body = await response.text();
  let json = null;
  try { json = JSON.parse(body); } catch { /* text */ }
  return { status: response.status, json, body };
}
// The Space the synthetic admin helps run (the member is in the same one).
const adminId = JSON.parse(Buffer.from(people.admin.token.split('.')[1], 'base64url').toString()).sub;
const mine = await (await fetch(`${supabase}/rest/v1/memberships?select=space_id,role&user_id=eq.${adminId}&role=eq.admin&limit=1`, {
  headers: { apikey: anonKey, Authorization: `Bearer ${people.admin.token}` },
})).json().catch(() => null);
const space = Array.isArray(mine) ? mine[0]?.space_id ?? null : null;
note('Setup', 'admin', 'found the admin\'s Space', Boolean(space), space ?? 'none');
const fakeId = '00000000-0000-4000-8000-000000000000';
// Refused by the database itself: "function not found" (PGRST202) would only mean this walk called it wrongly.
const refused = (r) => r.status >= 400 && r.json?.code !== 'PGRST202' && r.status !== 404;
const calls = [
  ['WhatsApp', 'member', 'whatsapp_start', { p_phone: '+2348000000000', p_agree: true }, refused],
  ['WhatsApp', 'member', 'my_whatsapp', {}, (r) => refused(r) || r.json?.open === false],
  ['Merch store', 'anon', 'store_catalogue', {}, (r) => refused(r) || (r.json?.open !== true && !(r.json?.products ?? []).length)],
  ['Merch store', 'member', 'store_catalogue', {}, (r) => refused(r) || (r.json?.open !== true && !(r.json?.products ?? []).length)],
  ['Merch store', 'admin', 'store_admin', { p_space: space ?? fakeId }, (r) => refused(r) || (r.json?.open === false && !(r.json?.products ?? []).length && !(r.json?.orders ?? []).length)],
  ['Merch store', 'admin', 'save_store_product', { p_space: space ?? fakeId, p_id: null, p_product: { name: 'Walk' } }, refused],
  ['Payouts', 'member', 'payout_balance', { p_space: space ?? fakeId }, refused],
  ['Payouts', 'admin', 'payout_balance', { p_space: space ?? fakeId }, refused],
  ['Payouts', 'admin', 'prepare_payout', { p_space: space ?? fakeId }, refused],
  ['Payouts', 'admin', 'save_payout_account', { p_space: space ?? fakeId, p_actor: adminId, p_bank_name: 'Test', p_account_name: 'Test', p_last4: '0000', p_recipient: 'RCP_walk' }, refused],
  ['Platform plans', 'admin', 'platform_set_space_plan', { p_space: space ?? fakeId, p_plan: 'free' }, refused],
  ['Platform plans', 'admin', 'platform_save_plan', { p_key: 'walk', p_name: 'Walk', p_amount_kobo: 100, p_interval_months: 1, p_max_members: 1, p_max_admins: 1 }, refused],
];
for (const [area, who, fn, args, ok] of calls) {
  const r = await rpc(who, fn, args);
  note(area, who, `rpc ${fn} refuses or answers off`, ok(r), `${r.status} ${r.body.slice(0, 180)}`);
}
// A read that's allowed while off, reported for the record (not a leak by itself).
const plan = await rpc('admin', 'space_plan', { p_space: space ?? fakeId });
note('Platform plans', 'admin', 'rpc space_plan (read; reported only)', true, `${plan.status} ${plan.body.slice(0, 180)}`);

// 5. Worker endpoints ---------------------------------------------------------------------------------------------------
const origin = base.origin;
async function worker(name, pathname, who, body, extraOrigin) {
  const headers = { Origin: extraOrigin ?? origin, 'Content-Type': 'application/json' };
  if (who !== 'anon') headers.Authorization = `Bearer ${people[who].token}`;
  const response = await fetch(workerUrl(name) + pathname, { method: body === undefined ? 'OPTIONS' : 'POST', headers, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: response.status, allow: response.headers.get('access-control-allow-origin'), body: await response.text() };
}
const noPaystack = (r) => r.status >= 400 && !/access_code|authorization_url|transfer_code|recipient_code/.test(r.body);
const endpoints = [
  ['Merch store', 'payments', '/v1/store/checkout', 'anon', { items: [{ product: fakeId, size: 'M', quantity: 1 }], delivery_id: fakeId, buyer: { name: 'Walk', email: 'qa-walk@example.test', phone: '08000000000' } }],
  ['Merch store', 'payments', '/v1/store/checkout', 'member', { items: [{ product: fakeId, size: 'M', quantity: 1 }], delivery_id: fakeId, buyer: { name: 'Walk', email: 'qa-walk@example.test', phone: '08000000000' } }],
  ['Payouts', 'payments', '/v1/payouts/account', 'member', { space: space ?? fakeId, bank_code: '058', account_number: '0000000000' }],
  ['Payouts', 'payments', '/v1/payouts/account', 'admin', { space: space ?? fakeId, bank_code: '058', account_number: '0000000000' }],
  ['Payouts', 'payments', '/v1/payouts/send', 'admin', { space: space ?? fakeId, payout: fakeId }],
  ['WhatsApp', 'notify', '/v1/whatsapp', 'anon', { from: '+2348000000000', text: 'hello' }],
  ['WhatsApp', 'notify', '/v1/whatsapp/webhook', 'anon', { from: '+2348000000000', text: 'hello' }],
];
// notify answers {"ok":true} to any address it doesn't know (its health answer): an address that gives exactly what a
// made-up one gives is not an endpoint.
const unknown = { notify: (await worker('notify', '/v1/no-such-address-walk', 'anon', {})).body };
for (const [area, name, pathname, who, body] of endpoints) {
  const r = await worker(name, pathname, who, body);
  const same = unknown[name] !== undefined && r.body === unknown[name];
  note(area, who, `POST ${name}${pathname} refuses`, noPaystack(r) || same,
    `${r.status} ${r.body.slice(0, 140)}${same ? ' (the same as a made-up address: no such endpoint)' : ''}`);
}
// A Space's own address: no Worker lets a <slug>.wemovetomorrow.com page call it while MT-08 is off.
for (const name of ['payments', 'files', 'notify', 'quran']) {
  const r = await worker(name, name === 'payments' ? '/v1/checkout' : '/v1/health', 'anon', undefined, 'https://noor.wemovetomorrow.com');
  note('Space address', 'anon', `${name} Worker doesn't allow https://noor.wemovetomorrow.com`, r.allow !== 'https://noor.wemovetomorrow.com',
    `${r.status} allow-origin=${r.allow ?? 'none'}`);
}

// Summary ------------------------------------------------------------------------------------------------------------
const leaks = results.filter((r) => !r.ok);
const rows = results.map((r) => `| ${r.ok ? '✅' : '❌'} | ${r.area} | ${r.who} | ${r.check} | ${r.saw.replace(/\|/g, '\\|')} |`);
await writeFile(path.join(output, 'results.json'), JSON.stringify(results, null, 2));
await writeFile(path.join(output, 'summary.md'), [
  `## Regression walk on staging, 390 px (${new Date().toISOString()})`,
  `Preview ${base.origin}. Member ${people.member.email}, admin ${people.admin.email}. **${leaks.length} leak(s)** in ${results.length} checks.`,
  '', '| | Feature | As | Check | Saw |', '|---|---|---|---|---|', ...rows, '',
].join('\n'));
console.log(`\n${leaks.length} leak(s) in ${results.length} checks.`);
process.exit(leaks.length ? 1 : 0);
