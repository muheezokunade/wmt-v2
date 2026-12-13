// F-19 (#272): a member's session ends when they sign out or their sessions are ended, through the
// real API, on the LOCAL Supabase stack only (`supabase start` in CI). It refuses any URL that isn't
// 127.0.0.1 or localhost, and uses the local demo keys the CLI prints. A synthetic member signs in on
// two "devices", signs out on one, then ends every session from the other. After each sign-out the
// access token from that session must stop working at once, not when it expires an hour later.
//
// Usage: SUPABASE_URL=http://127.0.0.1:54321 ANON_KEY=... SERVICE_KEY=... DB_URL=postgresql://... \
//          node scripts/security/session-revocation.mjs
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';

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
async function call(path, { method = 'GET', token, key = anonKey, body, prefer } = {}) {
  const headers = { ...keyHeaders(key), 'Content-Type': 'application/json', ...(prefer ? { Prefer: prefer } : {}) };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${url}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { status: res.status, data };
}
const brief = (r) => `HTTP ${r.status} ${JSON.stringify(r.data)?.slice(0, 160)}`;

const run = Date.now().toString(36);
const email = `qa-f19-session-${run}@example.test`;
const password = randomBytes(24).toString('base64url'); // made fresh each run, never stored
const made = await call('/auth/v1/admin/users', { method: 'POST', key: serviceKey, body: { email, password, email_confirm: true } });
if (made.status >= 300) throw new Error(`Making the member failed: HTTP ${made.status}`);
const me = made.data.id;
const space = sql(`insert into public.spaces (slug, name, created_by) values ('f19s-${run}', 'F19 sessions', '${me}') returning id`);
sql(`insert into public.memberships (space_id, user_id, role) values ('${space}', '${me}', 'member')
     on conflict (user_id, space_id) do update set status = 'active'`);

async function signIn() {
  const r = await call('/auth/v1/token?grant_type=password', { method: 'POST', body: { email, password } });
  if (!r.data?.access_token) throw new Error(`Signing in failed: HTTP ${r.status}`);
  return { access: r.data.access_token, refresh: r.data.refresh_token };
}
const readProfile = (token) => call(`/rest/v1/profiles?id=eq.${me}&select=id,first_name`, { token });
const rename = (token, name) =>
  call(`/rest/v1/profiles?id=eq.${me}`, { method: 'PATCH', token, body: { first_name: name }, prefer: 'return=representation' });
const storedName = () => sql(`select coalesce(first_name, '') from public.profiles where id = '${me}'`);
const works = (r) => r.status === 200 && Array.isArray(r.data) && r.data.length === 1;
const refused = (r) => r.status === 401 || (r.status === 200 && Array.isArray(r.data) && r.data.length === 0);

const phone = await signIn();
const laptop = await signIn();
check(works(await readProfile(phone.access)) && works(await readProfile(laptop.access)), 'signed in on two devices, both can read the profile');

// 1. Sign out on the phone only.
const out = await call('/auth/v1/logout?scope=local', { method: 'POST', token: phone.access });
check(out.status === 204, 'the phone signs out', brief(out));
const afterRead = await readProfile(phone.access);
check(refused(afterRead), 'the phone\'s old access token can no longer read the profile', brief(afterRead));
const afterWrite = await rename(phone.access, 'Changed after sign-out');
check(refused(afterWrite) && storedName() !== 'Changed after sign-out', 'nor change it', `${brief(afterWrite)}; stored name "${storedName()}"`);
const reuse = await call('/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: { refresh_token: phone.refresh } });
check(!reuse.data?.access_token, 'the phone\'s refresh token is refused', brief(reuse));
check(works(await readProfile(laptop.access)), 'the laptop, still signed in, keeps working');

// 2. From the laptop, end every session (what "sign out everywhere" and an admin's revoke do).
const everywhere = await call('/auth/v1/logout?scope=global', { method: 'POST', token: laptop.access });
check(everywhere.status === 204, 'the laptop signs out everywhere', brief(everywhere));
const laptopRead = await readProfile(laptop.access);
check(refused(laptopRead), 'the laptop\'s old access token can no longer read the profile', brief(laptopRead));
const laptopCall = await call('/rest/v1/rpc/export_my_data', { method: 'POST', token: laptop.access, body: {} });
check(laptopCall.status === 401, 'nor call the API\'s functions', brief(laptopCall));

// 3. What must keep working.
const again = await signIn();
check(works(await readProfile(again.access)), 'a fresh sign-in works straight away');
// verify_certificate is the one public page anyone may call without signing in.
const anon = await call('/rest/v1/rpc/verify_certificate', { method: 'POST', body: { p_code: 'NO-SUCH-CODE' } });
check(anon.status === 200, 'signed-out visitors still reach the API as before', brief(anon));
const service = await call(`/rest/v1/profiles?id=eq.${me}&select=id`, { key: serviceKey });
check(works(service), 'the service role is unaffected', brief(service));

console.log(`1..${n}`);
console.log(`# ${n - failures} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
