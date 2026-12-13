// F-10 (#263): admin MFA through the real API, on the LOCAL Supabase stack only (`supabase start` in
// CI). It refuses any URL that isn't 127.0.0.1 or localhost, and uses the local demo keys the CLI
// prints. A synthetic owner signs in with a password (aal1), is refused an admin action, enrolls a
// TOTP factor, passes a TOTP challenge (aal2) and then the same admin action works.
//
// Usage: SUPABASE_URL=http://127.0.0.1:54321 ANON_KEY=... SERVICE_KEY=... DB_URL=postgresql://... \
//          node scripts/security/mfa-api.mjs
import { createHmac, randomBytes } from 'node:crypto';
import { execFileSync } from 'node:child_process';

const { SUPABASE_URL: url, ANON_KEY: anonKey, SERVICE_KEY: serviceKey, DB_URL: dbUrl } = process.env;
if (!url || !anonKey || !serviceKey || !dbUrl) throw new Error('SUPABASE_URL, ANON_KEY, SERVICE_KEY and DB_URL are needed');
for (const u of [url, dbUrl]) {
  const host = new URL(u.replace(/^postgresql:/, 'http:')).hostname;
  if (!['127.0.0.1', 'localhost'].includes(host)) throw new Error('Local stack only: refusing ' + host);
}

let n = 0;
let failures = 0;
function check(ok, name, detail = '') {
  n += 1;
  if (!ok) failures += 1;
  console.log(`${ok ? 'ok' : 'not ok'} ${n} - ${name}${!ok && detail ? `\n#   ${detail}` : ''}`);
}
const sql = (q) => execFileSync('psql', [dbUrl, '-X', '-qAt', '-v', 'ON_ERROR_STOP=1', '-c', q], { encoding: 'utf8' }).trim();
const keyHeaders = (key) => (key.startsWith('sb_') ? { apikey: key } : { apikey: key, Authorization: `Bearer ${key}` });
async function call(path, { method = 'GET', token, key = anonKey, body } = {}) {
  const headers = { ...keyHeaders(key), 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${url}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { status: res.status, data };
}
const claims = (token) => JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));

// RFC 6238 TOTP, 30-second steps, 6 digits, SHA-1 (what Supabase Auth uses).
function totp(secret, at = Date.now()) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const ch of secret.replace(/=+$/, '').toUpperCase()) bits += alphabet.indexOf(ch).toString(2).padStart(5, '0');
  const key = Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 30000)));
  const h = createHmac('sha1', key).update(counter).digest();
  const o = h[h.length - 1] & 0xf;
  return String(((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000)).padStart(6, '0');
}

const run = Date.now().toString(36);
const email = `qa-f10-owner-${run}@example.test`;
const password = randomBytes(24).toString('base64url'); // made fresh each run, never stored
const made = await call('/auth/v1/admin/users', { method: 'POST', key: serviceKey, body: { email, password, email_confirm: true } });
if (made.status >= 300) throw new Error(`Making the owner failed: HTTP ${made.status}`);
const owner = made.data.id;
const space = sql(`insert into public.spaces (slug, name, created_by) values ('f10-${run}', 'F10', '${owner}') returning id`);
sql(`insert into public.memberships (space_id, user_id, role) values ('${space}', '${owner}', 'owner')
     on conflict (user_id, space_id) do update set role = 'owner', status = 'active'`);

const signedIn = await call('/auth/v1/token?grant_type=password', { method: 'POST', body: { email, password } });
const aal1 = signedIn.data?.access_token;
check(Boolean(aal1) && claims(aal1).aal === 'aal1', 'a password sign-in gives an aal1 token', `HTTP ${signedIn.status}`);

const family = (token, name) => call('/rest/v1/rpc/create_family', { method: 'POST', token, body: { p_space: space, p_name: name } });
const refused = await family(aal1, 'aal1 family');
check(refused.status >= 400 && refused.data?.code === '42501', 'the owner at aal1 is refused an admin action (create_family)',
  `HTTP ${refused.status} ${JSON.stringify(refused.data)}`);

const enrolled = await call('/auth/v1/factors', { method: 'POST', token: aal1, body: { factor_type: 'totp', friendly_name: `f10-${run}` } });
const factor = enrolled.data?.id;
const secret = enrolled.data?.totp?.secret;
check(Boolean(factor && secret), 'the owner can enroll a TOTP factor', `HTTP ${enrolled.status} ${JSON.stringify(enrolled.data)?.slice(0, 160)}`);

let aal2 = null;
if (factor && secret) {
  const challenge = await call(`/auth/v1/factors/${factor}/challenge`, { method: 'POST', token: aal1, body: {} });
  const wrong = await call(`/auth/v1/factors/${factor}/verify`, { method: 'POST', token: aal1,
    body: { challenge_id: challenge.data?.id, code: totp(secret) === '000000' ? '111111' : '000000' } });
  check(wrong.status >= 400, 'a wrong TOTP code is refused', `HTTP ${wrong.status}`);
  const challenge2 = await call(`/auth/v1/factors/${factor}/challenge`, { method: 'POST', token: aal1, body: {} });
  const verified = await call(`/auth/v1/factors/${factor}/verify`, { method: 'POST', token: aal1,
    body: { challenge_id: challenge2.data?.id, code: totp(secret) } });
  aal2 = verified.data?.access_token ?? null;
  check(Boolean(aal2) && claims(aal2).aal === 'aal2', 'the right TOTP code gives an aal2 token', `HTTP ${verified.status}`);
}
const allowed = aal2 ? await family(aal2, 'aal2 family') : { status: 0, data: 'no aal2 token' };
check(allowed.status === 200, 'the owner at aal2 can do the admin action', `HTTP ${allowed.status} ${JSON.stringify(allowed.data)}`);

const day = await call(`/rest/v1/memberships?select=role&space_id=eq.${space}&user_id=eq.${owner}`, { token: aal1 });
check(day.status === 200 && day.data?.length === 1, 'the owner at aal1 still reads their own membership (member-level access stays)',
  `HTTP ${day.status} ${JSON.stringify(day.data)}`);

console.log(`1..${n}`);
console.log(`# ${n - failures} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
