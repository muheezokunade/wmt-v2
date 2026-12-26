// F-11 (#264) abuse test: hammer the two things that cost money or capacity and show each is
// limited BEFORE the cost is paid. LOCAL Supabase stack only (`supabase start` in CI); it refuses any
// URL that isn't 127.0.0.1 or localhost, uses the local demo keys the CLI prints, and only synthetic
// @example.test addresses. No email leaves the runner: Auth's local mail catcher (Mailpit) takes it.
//
//   1. Sign-in codes. Each code is an email from a small shared allowance (F-06). Auth allows one
//      code a minute per address, but it checks that without a lock: on 13 Dec, 20 requests at once
//      for one address sent 20 emails. That is reported on #27 as a gap for Muheez to decide (a
//      free Turnstile check on sign-in would close it). This script prints how many emails a burst
//      sends, so the gap stays visible, and does not count it as a pass or a failure.
//   2. "Download my data" (rpc export_my_data) reads every member table in one call, the heaviest
//      thing a member can do. 25 calls at once from one member must give exactly 5 downloads and
//      20 refusals (HTTP 429, PT429), and the refused calls must read none of the member tables.
//   3. The public certificate check (rpc verify_certificate) is open to anyone signed out. 30 at
//      once from one address must stop at 20.
//
// What the local stack can't show: Auth's per-caller limits (30 code requests and 30 code checks per
// address in 5 minutes) are enforced by hosted Auth only; local Auth never applies them (tried on
// 13 Dec with 140 requests, with and without forwarding headers). They are pinned in supabase/auth.json,
// which scripts/auth-config.mjs compares with staging on every pull request, and checked in check 4.
//
// Usage: SUPABASE_URL=http://127.0.0.1:54321 ANON_KEY=... SERVICE_KEY=... MAILPIT_URL=http://127.0.0.1:54324 \
//        DB_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres node scripts/security/f11-abuse.mjs
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';

const { SUPABASE_URL: url, ANON_KEY: anonKey, SERVICE_KEY: serviceKey, MAILPIT_URL: mailUrl, DB_URL: dbUrl } = process.env;
if (!url || !anonKey || !serviceKey || !mailUrl || !dbUrl) {
  throw new Error('SUPABASE_URL, ANON_KEY, SERVICE_KEY, MAILPIT_URL and DB_URL are needed');
}
for (const u of [url, mailUrl, dbUrl]) {
  const host = new URL(u).hostname;
  if (!['127.0.0.1', 'localhost'].includes(host)) throw new Error('Local stack only: refusing ' + host);
}

let n = 0;
let failures = 0;
function check(ok, name, detail = '') {
  n += 1;
  if (!ok) failures += 1;
  console.log(`${ok ? 'ok' : 'not ok'} ${n} - ${name}${!ok && detail ? `\n#   ${detail}` : ''}`);
}
const keyHeaders = (key) => (key.startsWith('sb_') ? { apikey: key } : { apikey: key, Authorization: `Bearer ${key}` });
async function call(path, { method = 'POST', token, key = anonKey, body, headers: extra = {} } = {}) {
  const headers = { ...keyHeaders(key), 'Content-Type': 'application/json', ...extra };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${url}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { status: res.status, data };
}
const tally = (rs) => rs.reduce((t, r) => ({ ...t, [r.status]: (t[r.status] ?? 0) + 1 }), {});
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const sql = (q) => execFileSync('psql', [dbUrl, '-X', '-qAt', '-v', 'ON_ERROR_STOP=1', '-c', q], { encoding: 'utf8' }).trim();
const tag = `${Date.now().toString(36)}${randomBytes(3).toString('hex')}`;

async function makeMember(label) {
  const email = `qa-f11-abuse-${label}-${tag}@example.test`;
  const password = randomBytes(24).toString('base64url'); // made fresh each run, never stored
  const made = await call('/auth/v1/admin/users', { key: serviceKey, body: { email, password, email_confirm: true } });
  if (made.status >= 300) throw new Error(`Making the member failed: HTTP ${made.status}`);
  return { email, password, id: made.data?.id };
}
async function signIn({ email, password }) {
  const r = await call('/auth/v1/token?grant_type=password', { body: { email, password } });
  if (!r.data?.access_token) throw new Error(`Signing in failed: HTTP ${r.status}`);
  return r.data.access_token;
}
async function mailsTo(email) {
  const r = await fetch(`${mailUrl}/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}`);
  if (!r.ok) throw new Error(`Mailpit search failed: HTTP ${r.status}`);
  const body = await r.json();
  return body.messages_count ?? body.total ?? 0;
}

// 1. Sign-in codes: 20 at once for one existing account (recorded, not scored; see the header). ---
const codeMember = await makeMember('code');
const codeBurst = await Promise.all(Array.from({ length: 20 }, () =>
  call('/auth/v1/otp', { body: { email: codeMember.email, create_user: false } })));
await pause(2000); // let Mailpit take whatever was sent
const codeMails = await mailsTo(codeMember.email);
console.log(`# KNOWN GAP (reported on #27): 20 sign-in code requests at once for one address sent ${codeMails} email(s); responses ${JSON.stringify(tally(codeBurst))}`);
const late = await call('/auth/v1/otp', { body: { email: codeMember.email, create_user: false } });
check(late.status === 429, 'sign-in codes: once the burst is over, the next request for that address in the minute gets HTTP 429',
  `HTTP ${late.status} ${JSON.stringify(late.data)?.slice(0, 160)}`);

// 2. Download my data: 25 at once from one member. -----------------------------------------------
const exportMember = await makeMember('export');
const exportToken = await signIn(exportMember);
// Reads of two tables only the export touches for this member, before and after.
const exportTables = ['covenant_acceptances', 'month_reviews'];
const scans = async () => {
  await pause(3000); // a server process reports its table reads about a second after it goes idle
  return Number(sql(`select coalesce(sum(seq_scan + coalesce(idx_scan, 0)), 0) from pg_stat_user_tables
                      where schemaname = 'public' and relname in (${exportTables.map((t) => `'${t}'`).join(', ')})`));
};
const base = await scans();
const exportBurst = await Promise.all(Array.from({ length: 25 }, () =>
  call('/rest/v1/rpc/export_my_data', { token: exportToken, body: {} })));
const exportTally = tally(exportBurst);
const refused = exportBurst.filter((r) => r.status === 429);
check(exportTally[200] === 5, 'download my data: 25 calls at once from one member give exactly 5 downloads',
  `responses ${JSON.stringify(exportTally)}`);
check(exportTally[429] === 20 && refused.every((r) => r.data?.code === 'PT429'),
  'and the other 20 get HTTP 429 (PT429)', `responses ${JSON.stringify(exportTally)}; first refusal ${JSON.stringify(refused[0]?.data)}`);
const more = await Promise.all(Array.from({ length: 10 }, () =>
  call('/rest/v1/rpc/export_my_data', { token: exportToken, body: {} })));
// A download reads each member table once, so 5 downloads add exactly 10 reads of the two tables.
// Any read by the 30 refused calls would add more. (Counters can arrive late, so wait for them.)
let reads = 0;
for (let i = 0; i < 4 && reads < 10; i += 1) reads = (await scans()) - base;
if (reads === 10) reads = (await scans()) - base;
check(more.every((r) => r.status === 429) && reads === exportTables.length * 5,
  'the 30 refused downloads read none of the member tables (only the 5 downloads count: 10 reads)',
  `responses ${JSON.stringify(tally(more))}; reads of ${exportTables.join(' and ')}: ${reads}`);
const otherToken = await signIn(await makeMember('other'));
const other = await call('/rest/v1/rpc/export_my_data', { token: otherToken, body: {} });
check(other.status === 200, 'another member is not held back by the first', `HTTP ${other.status}`);

// 3. Certificate checks: 30 at once, signed out, from one address. ------------------------------
const address = `198.51.100.${Number.parseInt(randomBytes(1).toString('hex'), 16) % 250 + 1}`;
const certBurst = await Promise.all(Array.from({ length: 30 }, () =>
  call('/rest/v1/rpc/verify_certificate', { body: { p_code: `QA${tag}`.toUpperCase().slice(0, 10) }, headers: { 'CF-Connecting-IP': address } })));
const certTally = tally(certBurst);
check(certTally[200] === 20 && certTally[429] === 10,
  'certificate checks: 30 at once from one address stop at 20, the other 10 get HTTP 429',
  `responses ${JSON.stringify(certTally)}`);

// 4. The per-caller Auth limits hosted projects enforce are pinned in the repo. ------------------
let hosted = {};
try { hosted = JSON.parse(readFileSync(new URL('../../supabase/auth.json', import.meta.url), 'utf8')); } catch { /* missing: the check fails */ }
check(hosted.rate_limit_otp === 30 && hosted.rate_limit_verify === 30 && hosted.smtp_max_frequency === 60
  && hosted.rate_limit_email_sent === 250,
  'auth.json: 30 code requests and 30 code checks per caller in 5 minutes, 60 s per address, 250 emails an hour',
  JSON.stringify({ rate_limit_otp: hosted.rate_limit_otp, rate_limit_verify: hosted.rate_limit_verify,
    smtp_max_frequency: hosted.smtp_max_frequency, rate_limit_email_sent: hosted.rate_limit_email_sent }));

console.log(`1..${n}`);
console.log(`# ${n - failures} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
