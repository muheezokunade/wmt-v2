// SHOWN (Reviewer, #830 28 Dec 12:59): "I commit" through the real API, on the LOCAL Supabase stack only (`supabase start`
// in CI). The rules version kept is the one the app says it showed, and only when the date agrees; yesterday's app, which
// sends p_space alone, still works and is kept as the old words. Made-up people in a made-up group; it refuses any URL that
// isn't 127.0.0.1 or localhost, and uses the local demo keys the CLI prints.
//
// Usage: SUPABASE_URL=http://127.0.0.1:54321 ANON_KEY=... SERVICE_KEY=... DB_URL=postgresql://... node scripts/security/rules-shown.mjs
import { execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';

const { SUPABASE_URL: url, ANON_KEY: anonKey, SERVICE_KEY: serviceKey, DB_URL: dbUrl } = process.env;
if (!url || !anonKey || !serviceKey || !dbUrl) throw new Error('SUPABASE_URL, ANON_KEY, SERVICE_KEY and DB_URL are needed');
for (const u of [url, dbUrl]) if (!['127.0.0.1', 'localhost'].includes(new URL(u).hostname)) throw new Error('Local stack only: refusing ' + new URL(u).hostname);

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
const sql = (q) => execFileSync('psql', [dbUrl, '-X', '-qAt', '-v', 'ON_ERROR_STOP=1', '-c', q], { encoding: 'utf8' }).trim();

async function person(label) {
  const email = `qa-rules-shown-${label}-${Date.now().toString(36)}@example.test`;
  const password = randomBytes(24).toString('base64url'); // made fresh each run, never stored
  const made = await call('/auth/v1/admin/users', { method: 'POST', key: serviceKey, body: { email, password, email_confirm: true } });
  if (made.status >= 300) throw new Error(`Making the person failed: HTTP ${made.status}`);
  const r = await call('/auth/v1/token?grant_type=password', { method: 'POST', body: { email, password } });
  if (!r.data?.access_token) throw new Error(`Signing in failed: HTTP ${r.status}`);
  return { id: made.data.id, token: r.data.access_token };
}

// Two made-up groups: one whose prayers stand apart from today (Lagos), one with no date.
const dated = randomUUID();
const undated = randomUUID();
sql(`insert into public.spaces (id, slug, name) values ('${dated}', 'qa-shown-${dated.slice(0, 8)}', 'Made-up group'), ('${undated}', 'qa-shown-${undated.slice(0, 8)}', 'Another made-up group');
     insert into public.space_settings (space_id) values ('${dated}'), ('${undated}');
     update public.space_settings set prayers_apart_from = (now() at time zone 'Africa/Lagos')::date where space_id = '${dated}';`);
const people = {};
for (const [label, space] of [['old', dated], ['new', dated], ['says-old', dated], ['unknown', dated], ['nodate', undated]]) {
  const p = await person(label);
  sql(`update public.profiles set first_name = 'Made-up', gender = 'sister', time_zone = 'Africa/Lagos' where id = '${p.id}';
       insert into public.memberships (space_id, user_id, role) values ('${space}', '${p.id}', 'member');`);
  people[label] = { ...p, space };
}
const kept = (p) => sql(`select coalesce(string_agg(version, ','), 'none') from public.covenant_acceptances where user_id = '${p.id}'`);
const accept = (p, body) => call('/rest/v1/rpc/accept_covenant', { method: 'POST', token: p.token, body });

let r = await accept(people.old, { p_space: people.old.space });
check(r.status === 200, "yesterday's app (p_space alone) still works", brief(r));
check(kept(people.old) === '2026-12', "and it's kept as the old words it showed", kept(people.old));
r = await accept(people.new, { p_space: people.new.space, p_shown: '2027-01' });
check(r.status === 200 && kept(people.new) === '2027-01', 'the new words shown, and the date agrees: kept as 2027-01', `${brief(r)} kept ${kept(people.new)}`);
r = await accept(people['says-old'], { p_space: people['says-old'].space, p_shown: '2026-12' });
check(r.status === 200 && kept(people['says-old']) === '2026-12', 'the old words shown after the date: kept as 2026-12', `${brief(r)} kept ${kept(people['says-old'])}`);
r = await accept(people.nodate, { p_space: people.nodate.space, p_shown: '2027-01' });
check(r.status === 200 && kept(people.nodate) === '2026-12', 'the app says new words but the group has no date: kept as 2026-12', `${brief(r)} kept ${kept(people.nodate)}`);
r = await accept(people.unknown, { p_space: people.unknown.space, p_shown: '2027-02' });
check(r.status === 400 && r.data?.code === '22023' && kept(people.unknown) === 'none', 'an unknown version is refused, and nothing is kept', `${brief(r)} kept ${kept(people.unknown)}`);
r = await call('/rest/v1/rpc/accept_covenant', { method: 'POST', body: { p_space: dated } });
check(r.status === 401 || r.status === 403 || r.status === 404, 'signed out, it is refused', brief(r));

console.log(`1..${n}`);
if (failures) process.exit(1);
