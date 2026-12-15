// F-11 (Muheez, 13 Dec): Turnstile in front of sign-in codes, through the real Auth API on the LOCAL
// Supabase stack only (`supabase start` in CI; it refuses any URL that isn't 127.0.0.1 or localhost).
// Every code request costs an email from a small shared allowance (F-06), so a script that asks for
// codes in bulk can use it up and lock members out.
//   1. A burst of 20 code requests with no Turnstile token sends 0 emails.
//   2. Each of them is refused by Auth as a captcha failure (HTTP 400).
//   3. A normal request that carries a token is still accepted and sends its code.
// CI runs it twice: on main's settings (no captcha anywhere, as staging is today, so 1 fails) and
// with [auth.captcha] turned on using Cloudflare's published test secret, which accepts Cloudflare's
// published dummy token (all pass). No real Turnstile key is used or needed.
//
// Usage: SUPABASE_URL=http://127.0.0.1:54321 ANON_KEY=... MAILPIT_URL=http://127.0.0.1:54324 node scripts/security/f11-turnstile.mjs
const { SUPABASE_URL: url, ANON_KEY: anonKey } = process.env;
const mailpit = process.env.MAILPIT_URL ?? 'http://127.0.0.1:54324';
if (!url || !anonKey) throw new Error('SUPABASE_URL and ANON_KEY are needed');
for (const u of [url, mailpit]) {
  const host = new URL(u).hostname;
  if (!['127.0.0.1', 'localhost'].includes(host)) throw new Error('Local stack only: refusing ' + host);
}

/** Cloudflare's published dummy token, accepted by its published test secrets. */
const TEST_TOKEN = 'XXXX.DUMMY.TOKEN.XXXX';

let n = 0;
let failures = 0;
function check(ok, name, detail = '') {
  n += 1;
  if (!ok) failures += 1;
  console.log(`${ok ? 'ok' : 'not ok'} ${n} - ${name}${!ok && detail ? `\n#   ${detail}` : ''}`);
}
const headers = anonKey.startsWith('sb_')
  ? { apikey: anonKey, 'Content-Type': 'application/json' }
  : { apikey: anonKey, Authorization: `Bearer ${anonKey}`, 'Content-Type': 'application/json' };
async function askForCode(email, token) {
  const body = { email, create_user: true };
  // The shape supabase-js sends for signInWithOtp({ options: { captchaToken } }).
  if (token) body.gotrue_meta_security = { captcha_token: token };
  const res = await fetch(`${url}/auth/v1/otp`, { method: 'POST', headers, body: JSON.stringify(body) });
  const text = await res.text();
  return { status: res.status, text: text.slice(0, 200) };
}
async function mailsTo(prefix) {
  const res = await fetch(`${mailpit}/api/v1/search?query=${encodeURIComponent(`to:${prefix}`)}&limit=200`);
  if (!res.ok) throw new Error(`Mailpit search failed: HTTP ${res.status}`);
  const data = await res.json();
  return Number(data.messages_count ?? data.total ?? (data.messages ?? []).length);
}
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const run = `qa-f11-ts-${Date.now().toString(36)}`;
const burst = [];
for (let i = 0; i < 20; i += 1) burst.push(await askForCode(`${run}-burst-${i}@example.test`));
await pause(3000);
const burstMails = await mailsTo(`${run}-burst-`);
check(burstMails === 0, 'F-11: a burst of 20 code requests with no Turnstile token sends 0 emails',
  `${burstMails} email(s) sent; statuses ${burst.map((r) => r.status).join(',')}`);
const refused = burst.filter((r) => r.status === 400 && /captcha/i.test(r.text)).length;
check(refused === 20, 'F-11: each request without a token is refused as a captcha failure',
  `${refused} of 20 refused that way; first answer HTTP ${burst[0].status} ${burst[0].text}`);

const normal = await askForCode(`${run}-normal@example.test`, TEST_TOKEN);
await pause(3000);
const normalMails = await mailsTo(`${run}-normal@`);
check(normal.status === 200 && normalMails === 1, 'F-11: a normal code request with a token is accepted and sends its code',
  `HTTP ${normal.status} ${normal.text}; ${normalMails} email(s)`);

console.log(`1..${n}`);
process.exit(failures ? 1 : 0);
