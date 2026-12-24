// ADDRESS-CHECK (Reviewer, #830, 24 Dec): the morning of 29 December's test list (docs/runbooks/main-address.md, part F), from
// outside, in a browser that keeps nothing. It only reads: it never signs in, sends a form or saves anything anywhere.
//   node scripts/go-live/address-check.mjs before   the main address still opens the old app; app. and wmt-v2.pages.dev as now
//     With ADDRESS_CHECK_NEW_NS="a.ns.cloudflare.com b.ns.cloudflare.com" (the new zone's two nameservers, part C0), it also
//     checks the old site opens, with a valid certificate, at the addresses those nameservers give for @ and www, before the
//     nameservers change (C7). It prints pass or fail, never an address.
//   node scripts/go-live/address-check.mjs after    wemovetomorrow.com and www open our pages; everything else goes across to app.
// Email and DNS records are compared as fingerprints only: it prints "same" or "changed", never a value. `before` writes them to
// address-check-dns.json; `after` compares with that file when it's there (the workflow brings the last `before` run's).
// Exit 1 when anything is wrong. Each line says what was opened, where it ended, and what was expected.
import { createHash } from 'node:crypto';
import { promises as dnsp } from 'node:dns';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import tls from 'node:tls';
import { chromium } from '@playwright/test';

const mode = process.argv[2];
if (mode !== 'before' && mode !== 'after') { console.error('Usage: address-check.mjs before|after'); process.exit(2); }
const MAIN = 'https://wemovetomorrow.com';
const WWW = 'https://www.wemovetomorrow.com';
const APP = 'https://app.wemovetomorrow.com';
const PAGES = 'https://wmt-v2.pages.dev';
const DNS_FILE = process.env.ADDRESS_CHECK_DNS ?? 'address-check-dns.json';
/**
 * A rehearsal on a builder's machine: ADDRESS_CHECK_LOCAL=127.0.0.1:8443 sends the three addresses to a local copy of the build
 * (scripts/go-live/address-check-local.mjs). Then the certificate, the DNS records, http:// and wmt-v2.pages.dev aren't checked.
 */
const LOCAL = process.env.ADDRESS_CHECK_LOCAL ?? '';
/** Made up, so nothing real is looked at: a friend's code, an invite and a certificate that don't exist. */
const CODE = 'CHECK0000';

const results = [];
const say = (ok, what, detail) => { results.push(ok); console.log(`${ok ? 'ok    ' : 'WRONG '} ${what}${detail ? `: ${detail}` : ''}`); };

// --- DNS: fingerprints of the email and verification records, never their values ---------------------------------------------
// [name, type, must have one]. The signing records (DKIM) decide whether a code lands in the inbox: Resend's must be there;
// Brevo's (two CNAMEs, added 24 December) are compared when they are. The main domain has no MX (it receives no mail: Claude 1,
// 24 Dec), so that one is compared only if it appears.
const RECORDS = [['wemovetomorrow.com', 'MX', false], ['wemovetomorrow.com', 'TXT', true], ['send.wemovetomorrow.com', 'MX', true],
  ['send.wemovetomorrow.com', 'TXT', true], ['_dmarc.wemovetomorrow.com', 'TXT', true], ['resend._domainkey.send.wemovetomorrow.com', 'TXT', true],
  ['brevo1._domainkey.send.wemovetomorrow.com', 'CNAME', false], ['brevo2._domainkey.send.wemovetomorrow.com', 'CNAME', false],
  // Brevo wouldn't authenticate without its own DMARC on send.
  ['_dmarc.send.wemovetomorrow.com', 'TXT', false],
  // Brevo may give one TXT record instead of the two CNAMEs.
  ['mail._domainkey.send.wemovetomorrow.com', 'TXT', false]];
const NONE = 'none';
async function fingerprint(name, type) {
  const response = await fetch(`https://cloudflare-dns.com/dns-query?name=${name}&type=${type}`, { headers: { accept: 'application/dns-json' } });
  if (!response.ok) throw new Error(`DNS lookup answered ${response.status}`);
  const body = await response.json();
  const want = { MX: 15, TXT: 16, CNAME: 5 }[type];
  const values = (body.Answer ?? []).filter((a) => a.type === want).map((a) => String(a.data).toLowerCase()).sort();
  // No record is "none", never a fingerprint, so two empty answers are never read as "same".
  return values.length ? createHash('sha256').update(JSON.stringify(values)).digest('hex') : NONE;
}
async function dns() {
  const now = {};
  for (const [name, type] of RECORDS) now[`${type} ${name}`] = await fingerprint(name, type);
  if (mode === 'before') {
    writeFileSync(DNS_FILE, JSON.stringify({ made: new Date().toISOString(), records: now }, null, 2));
    for (const [name, type, must] of RECORDS) {
      const found = now[`${type} ${name}`] !== NONE;
      if (must || found) say(found, `DNS ${type} ${name}`, found ? 'there (noted, no value)' : NONE);
      else console.log(`note   DNS ${type} ${name}: ${NONE} yet`);
    }
    return;
  }
  if (!existsSync(DNS_FILE)) { say(false, 'DNS: no fingerprints from a before run to compare with'); return; }
  const saved = JSON.parse(readFileSync(DNS_FILE, 'utf8'));
  console.log(`comparing with the before run made ${saved.made ?? 'at an unknown time'}`);
  const then = saved.records ?? {};
  for (const [name, type, must] of RECORDS) {
    const key = `${type} ${name}`;
    const [was, is] = [then[key] ?? NONE, now[key]];
    if (was === NONE && is === NONE) { if (must) say(false, `DNS ${key}`, `${NONE}, in both`); else console.log(`note   DNS ${key}: ${NONE}, in both`); continue; }
    say(was === is, `DNS ${key}`, was === is ? 'same' : is === NONE ? `changed: ${NONE} now` : was === NONE ? `changed: ${NONE} before` : 'changed');
  }
}

// --- The certificate on the main address and www --------------------------------------------------------------------------
/** Internet addresses never reach the output, not even in an error message. */
const noAddress = (text) => String(text).replace(/\b\d{1,3}(?:\.\d{1,3}){3}\b/g, '(an address)').replace(/\b[0-9a-f]{0,4}(?::[0-9a-f]{0,4}){2,7}\b/gi, '(an address)');
/** The certificate `host` gets, asking `at` (an address) when given, else wherever `host` leads. */
function certificate(host, at = host) {
  return new Promise((resolve) => {
    const socket = tls.connect({ host: at, port: 443, servername: host, timeout: 15000 }, () => {
      const cert = socket.getPeerCertificate();
      const ok = socket.authorized && new Date(cert.valid_to) > new Date(Date.now() + 7 * 86400000);
      resolve([ok, socket.authorized ? `valid until ${new Date(cert.valid_to).toISOString().slice(0, 10)}` : String(socket.authorizationError)]);
      socket.end();
    });
    socket.on('error', (error) => resolve([false, noAddress(error.message)]));
    socket.on('timeout', () => { socket.destroy(); resolve([false, 'no answer']); });
  });
}

// --- Before the nameservers change (C7): the old site, at the addresses the new zone gives ----------------------------------
const NEW_NS = (process.env.ADDRESS_CHECK_NEW_NS ?? '').split(/[\s,]+/).filter(Boolean);
async function throughNewNameservers() {
  const what = 'the old site through the new nameservers';
  if (LOCAL) return;
  if (!NEW_NS.length) { console.log(`note   ${what}: not asked (give the new zone's two nameservers to check it)`); return; }
  if (!NEW_NS.every((ns) => /^[a-z0-9-]+\.ns\.cloudflare\.com$/i.test(ns))) { say(false, what, 'each nameserver must be a name ending in .ns.cloudflare.com'); return; }
  const where = {};
  try {
    const servers = (await Promise.all(NEW_NS.map((ns) => dnsp.resolve4(ns)))).flat();
    const asked = new dnsp.Resolver({ timeout: 5000, tries: 2 });
    asked.setServers(servers);
    // @ is an A record in the new zone; www a CNAME to the old site's Netlify name, which leads on to its addresses.
    where['wemovetomorrow.com'] = (await asked.resolve4('wemovetomorrow.com'))[0];
    const www = await asked.resolveCname('www.wemovetomorrow.com').catch(() => []);
    where['www.wemovetomorrow.com'] = www.length ? (await dnsp.resolve4(www[0]))[0] : (await asked.resolve4('www.wemovetomorrow.com'))[0];
  } catch (error) {
    say(false, what, `the new nameservers didn't answer for @ and www (${noAddress(error.code ?? error.message)})`);
    return;
  }
  const mapped = await chromium.launch({ args: [`--host-resolver-rules=${Object.entries(where).map(([host, ip]) => `MAP ${host} ${ip}`).join(', ')}`] });
  try {
    for (const [host, ip] of Object.entries(where)) {
      const [ok, detail] = await certificate(host, ip);
      say(ok, `certificate for ${host}, at the address the new nameservers give`, detail);
      const r = await open(`https://${host}/`, mapped);
      say(!r.error && r.status < 400 && !r.ours, `https://${host}/ opens the old app at the address the new nameservers give`,
        r.error ? noAddress(r.error) : r.ours ? 'it opens ours' : `status ${r.status}`);
    }
  } finally {
    await mapped.close();
  }
}

// --- Pages, in a browser that keeps nothing --------------------------------------------------------------------------------
const browser = await chromium.launch(LOCAL ? { args: [`--host-resolver-rules=${['wemovetomorrow.com', 'www.wemovetomorrow.com', 'app.wemovetomorrow.com']
  .map((host) => `MAP ${host} ${LOCAL}`).join(', ')}`, '--no-proxy-server'] } : {});
/** Opens `url` in a fresh private context, follows every redirect and our own sending across, and says where it ended. */
async function open(url, using = browser) {
  const context = await using.newContext({ serviceWorkers: 'block', ignoreHTTPSErrors: Boolean(LOCAL) });
  const page = await context.newPage();
  const visited = [];
  page.on('framenavigated', (frame) => { if (frame === page.mainFrame()) visited.push(frame.url()); });
  let status = 0;
  try {
    const response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
    status = response?.status() ?? 0;
    await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => undefined);
    await page.waitForTimeout(1500); // our page decides on the main address once it has started
    const html = await page.content();
    return { status, end: page.url(), visited, ours: html.includes('data-look="'), text: await page.locator('body').innerText().catch(() => '') };
  } catch (error) {
    return { status, end: page.url(), visited, ours: false, text: '', error: error.message.split('\n')[0] };
  } finally {
    await context.close();
  }
}
const where = (r) => (r.error ? `${r.error} (at ${r.end})` : r.end);
const same = (a, b) => a.replace(/\/$/, '') === b.replace(/\/$/, '');
async function opensOurs(url) {
  const r = await open(url);
  say(!r.error && r.status < 400 && r.ours && new URL(r.end).host === new URL(url).host, `${url} opens ours as now`, where(r));
}

if (mode === 'before') {
  const r = await open(MAIN + '/');
  say(!r.error && r.status < 400 && !r.ours, `${MAIN}/ still opens the old app`, r.ours ? 'it opens ours already' : where(r));
  await opensOurs(APP + '/');
  await opensOurs(APP + '/signin');
  await opensOurs(PAGES + '/');
  await throughNewNameservers();
} else {
  for (const host of LOCAL ? [] : ['wemovetomorrow.com', 'www.wemovetomorrow.com']) {
    const [ok, detail] = await certificate(host);
    say(ok, `certificate for ${host}`, detail);
  }
  // Pages that stay on the main address, from the main address, from www and from http; each ends on the main address.
  const stay = [['/', '/'], ['/about', '/about'], ['/how-it-works', '/how-it-works'], ['/rules', '/rules'], ['/manifesto', '/manifesto'],
    ['/privacy', '/privacy'], ['/terms', '/terms'], ['/contact', '/contact'], ['/about/', '/about'], ['/how-it-works/', '/how-it-works'],
    ['/rules/', '/rules'], ['/privacy/', '/privacy'], ['/terms/', '/terms'],
    ['/events/goal-setting-night-2027', '/events/goal-setting-night-2027'],
    ['/resources', '/how-it-works'], ['/resources/', '/how-it-works'], ['/muslim-accountability-community', '/about'],
    ['/muslim-accountability-community/', '/about'], ['/belt-system', '/how-it-works#belts']];
  for (const [path, to] of stay) {
    for (const from of LOCAL ? [MAIN, WWW] : [MAIN, WWW, 'http://wemovetomorrow.com']) {
      const r = await open(from + path);
      const end = r.error ? null : new URL(r.end);
      const ok = end && end.origin === MAIN && same(end.pathname + end.hash, to) && r.ours && r.status < 400;
      say(Boolean(ok), `${from}${path} → ${MAIN}${to}`, where(r));
    }
  }
  const gsn = await open(MAIN + '/goal-setting-night');
  say(!gsn.error && new URL(gsn.end).origin === MAIN && /^\/(?:goal-setting-night|events\/goal-setting-night-2027)$/.test(new URL(gsn.end).pathname),
    `${MAIN}/goal-setting-night stays on the main address (the event)`, where(gsn));
  // The files themselves, not a page.
  for (const [path, type] of LOCAL ? [] : [['/sitemap.xml', /xml/], ['/robots.txt', /text\/plain/], ['/og-image.png', /image\/png/]]) {
    const response = await fetch(MAIN + path, { redirect: 'follow' }).catch((error) => ({ ok: false, headers: new Headers(), statusText: error.message }));
    const kind = response.headers.get('content-type') ?? '';
    say(response.ok && type.test(kind), `${MAIN}${path} is the file`, kind || response.statusText);
  }
  // Sent across to app.: where it should end, or (for app screens that send a signed-out visitor to sign-in) where it should go.
  const across = [['/2027', '/join/2027'], ['/join/2027', '/join/2027'], [`/join/2027?friend=${CODE}`, `/join/2027?friend=${CODE}`],
    [`/invite/${CODE}`, `/invite/${CODE}`], ['/signup', '/join/2027'], ['/login', '/signin'], ['/login?onboarding=continue', '/signin'],
    ['/forgot-password', '/signin'], ['/signin', '/signin'], ['/home', '/today'], ['/dashboard', '/today'], ['/leaderboard', '/today'],
    ['/journal', '/today'], ['/rant', '/community'], [`/verify/${CODE}`, `/verify/${CODE}`], ['/today', '/today'], ['/goals', '/goals'],
    ['/community', '/community'], ['/you', '/you'], ['/admin', '/admin'], ['/nothing-here', '/nothing-here']];
  for (const [path, to] of across) {
    for (const from of [MAIN, WWW]) {
      const r = await open(from + path);
      const went = r.visited.some((u) => same(u, APP + to));
      say(!r.error && went && new URL(r.end).origin === APP, `${from}${path} → ${APP}${to}`, where(r));
    }
  }
  // Join lands on app.'s Join page, and a friend's code goes with it.
  const join = await open(`${MAIN}/?friend=${CODE}`);
  say(!join.error && new URL(join.end).origin === MAIN && join.ours, `${MAIN}/?friend=… opens the home page`, where(join));
  const joined = await open(`${MAIN}/join/2027?friend=${CODE}`);
  say(!joined.error && same(joined.end, `${APP}/join/2027?friend=${CODE}`) && joined.ours && /join/i.test(joined.text),
    `Join lands on ${APP}/join/2027 with the friend's code`, where(joined));
  // Never off our addresses.
  const odd = await open(`${MAIN}//example.com`);
  say(!odd.error && /(^|\.)wemovetomorrow\.com$/.test(new URL(odd.end).hostname), `${MAIN}//example.com stays on our addresses`, where(odd));
  // What should stay exactly as it was.
  await opensOurs(APP + '/');
  await opensOurs(APP + '/signin');
  if (!LOCAL) await opensOurs(PAGES + '/');
}
await browser.close();
if (!LOCAL) await dns().catch((error) => say(false, 'DNS records could not be read', error.message));

const wrong = results.filter((ok) => !ok).length;
console.log(`\n${results.length - wrong} of ${results.length} as expected.`);
process.exit(wrong ? 1 : 0);
