// F-11 (#264): sign-in limits, through the real Auth API on the LOCAL Supabase stack only
// (`supabase start` in CI; it refuses any URL that isn't 127.0.0.1 or localhost). Each sign-in code
// costs an email from a small shared allowance (F-06), and a 6-digit code must not be guessable.
//   1. One address can't ask for a new code again within 60 seconds.
//   2. One caller can't check more than 30 codes in 5 minutes.
//   3. supabase/auth.json, which CI applies to staging, pins the same limits, so staging and
//      production don't run on whatever their dashboards happen to hold.
//
// Usage: SUPABASE_URL=http://127.0.0.1:54321 ANON_KEY=... node scripts/security/sign-in-limits.mjs
import { readFileSync } from 'node:fs';

const { SUPABASE_URL: url, ANON_KEY: anonKey } = process.env;
if (!url || !anonKey) throw new Error('SUPABASE_URL and ANON_KEY are needed');
const host = new URL(url).hostname;
if (!['127.0.0.1', 'localhost'].includes(host)) throw new Error('Local stack only: refusing ' + host);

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
async function post(path, body, extra = {}) {
  const res = await fetch(`${url}${path}`, { method: 'POST', headers: { ...headers, ...extra }, body: JSON.stringify(body) });
  const text = await res.text();
  return { status: res.status, text: text.slice(0, 200) };
}
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const email = `qa-f11-signin-${Date.now().toString(36)}@example.test`;

// 1. A second code to the same address, a couple of seconds after the first.
const first = await post('/auth/v1/otp', { email, create_user: true });
check(first.status === 200, 'the first code is sent', `HTTP ${first.status} ${first.text}`);
await pause(2500);
const second = await post('/auth/v1/otp', { email, create_user: true });
check(second.status === 429 && /after \d+ seconds?/.test(second.text),
  'a second code to the same address 2.5 seconds later is refused, saying how long to wait',
  `HTTP ${second.status} ${second.text}`);
const wait = Number(/after (\d+) seconds?/.exec(second.text)?.[1] ?? 0);
check(wait >= 55, 'and the wait is about a minute, matching the app\'s first resend step', `wait ${wait} seconds`);

// 2. Guessing the code: 31 wrong codes from this caller.
let firstRefusal = 0;
for (let i = 1; i <= 31 && !firstRefusal; i += 1) {
  const r = await post('/auth/v1/verify', { type: 'email', email, token: String(100000 + i) });
  if (r.status === 429) firstRefusal = i;
}
check(firstRefusal > 0 && firstRefusal <= 31, 'checking more than 30 codes in 5 minutes is refused',
  firstRefusal ? `refused at try ${firstRefusal}` : 'never refused in 31 tries');
// Trial: does local Auth key its limit on a forwarded address header?
for (const [name, ip] of [['X-Forwarded-For', '203.0.113.7'], ['CF-Connecting-IP', '203.0.113.8'], ['X-Real-IP', '203.0.113.9']]) {
  let refusedAt = 0;
  for (let i = 1; i <= 31 && !refusedAt; i += 1) {
    const r = await post('/auth/v1/verify', { type: 'email', email, token: String(200000 + i) }, { [name]: ip });
    if (r.status === 429) refusedAt = i;
  }
  console.log(`# trial ${name}: ${refusedAt ? `refused at try ${refusedAt}` : 'never refused in 31 tries'}`);
}

// 3. The hosted settings kept in the repo pin the same limits.
const hosted = JSON.parse(readFileSync(new URL('../../supabase/auth.json', import.meta.url), 'utf8'));
check(hosted.smtp_max_frequency === 60, 'auth.json: 60 seconds between codes to one address',
  `smtp_max_frequency = ${hosted.smtp_max_frequency}`);
check(hosted.rate_limit_verify === 30, 'auth.json: 30 code checks per caller in 5 minutes',
  `rate_limit_verify = ${hosted.rate_limit_verify}`);
check(hosted.rate_limit_otp === 30, 'auth.json: 30 code requests per caller in 5 minutes',
  `rate_limit_otp = ${hosted.rate_limit_otp}`);

console.log(`1..${n}`);
console.log(`# ${n - failures} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
