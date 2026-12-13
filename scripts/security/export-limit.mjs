// F-11 (#264): "Download my data" (rpc export_my_data) is limited per member, through the real API, on
// the LOCAL Supabase stack only (`supabase start` in CI). It refuses any URL that isn't 127.0.0.1 or
// localhost, and uses the local demo keys the CLI prints. The API matters here: PostgREST runs a stable
// function in a read-only transaction, so a limit that counts has to live in a volatile function.
//
// Usage: SUPABASE_URL=http://127.0.0.1:54321 ANON_KEY=... SERVICE_KEY=... node scripts/security/export-limit.mjs
import { randomBytes } from 'node:crypto';

const { SUPABASE_URL: url, ANON_KEY: anonKey, SERVICE_KEY: serviceKey } = process.env;
if (!url || !anonKey || !serviceKey) throw new Error('SUPABASE_URL, ANON_KEY and SERVICE_KEY are needed');
if (!['127.0.0.1', 'localhost'].includes(new URL(url).hostname)) throw new Error('Local stack only: refusing ' + new URL(url).hostname);

let n = 0;
let failures = 0;
function check(ok, name, detail = '') {
  n += 1;
  if (!ok) failures += 1;
  console.log(`${ok ? 'ok' : 'not ok'} ${n} - ${name}${!ok && detail ? `\n#   ${detail}` : ''}`);
}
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
const brief = (r) => `HTTP ${r.status} ${JSON.stringify(r.data)?.slice(0, 160)}`;

async function member(label) {
  const email = `qa-f11-export-${label}-${Date.now().toString(36)}@example.test`;
  const password = randomBytes(24).toString('base64url'); // made fresh each run, never stored
  const made = await call('/auth/v1/admin/users', { method: 'POST', key: serviceKey, body: { email, password, email_confirm: true } });
  if (made.status >= 300) throw new Error(`Making the member failed: HTTP ${made.status}`);
  const r = await call('/auth/v1/token?grant_type=password', { method: 'POST', body: { email, password } });
  if (!r.data?.access_token) throw new Error(`Signing in failed: HTTP ${r.status}`);
  return r.data.access_token;
}
const exportData = (token) => call('/rest/v1/rpc/export_my_data', { method: 'POST', token, body: {} });

const first = await member('a');
const results = [];
for (let i = 0; i < 5; i += 1) results.push(await exportData(first));
check(results.every((r) => r.status === 200 && r.data?.account_id), 'a member downloads their data 5 times in an hour',
  results.map(brief).join(' | '));
const sixth = await exportData(first);
check(sixth.status === 429, 'the 6th download in the hour gets HTTP 429', brief(sixth));
check(sixth.data?.code === 'PT429' && /Try again in \d+ seconds/.test(sixth.data?.hint ?? ''),
  'the 429 says how long to wait', brief(sixth));
const other = await exportData(await member('b'));
check(other.status === 200, 'another member is not held back by the first', brief(other));
const anon = await exportData(undefined);
check(anon.status === 401 || anon.status === 403 || anon.status === 404, 'signed out, the export is refused', brief(anon));

console.log(`1..${n}`);
if (failures) process.exit(1);
