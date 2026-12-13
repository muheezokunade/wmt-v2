// F-19 (#272): access tests through the real API, on the LOCAL Supabase stack only (`supabase start`
// in CI). It never reads a staging or production key: it takes the local demo keys that the CLI
// prints, and refuses any URL that isn't 127.0.0.1 or localhost.
//
// Two Spaces, A and B. Space A has an owner, an admin and a member; Space B has its own owner,
// admin and member (the "victims"). Every user signs in for a real JWT, and every call goes through
// PostgREST, the way the app makes it. It checks:
//   1. Reads: anon and Space A's people get no Space B row from any table with a space_id.
//   2. Calls: Space A's owner calls every SECURITY DEFINER function members may call, aimed at
//      Space B (Space and person parameters filled with Space B's), then aimed at its own Space with
//      Space B's people. After each call, Space B's rows and its people's profiles must be unchanged,
//      and no row in Space A may name a Space B-only person.
//   3. Anon: every SECURITY DEFINER function in public is refused to anon, apart from the allow-list.
//
// Usage: SUPABASE_URL=http://127.0.0.1:54321 ANON_KEY=... SERVICE_KEY=... DB_URL=postgresql://... \
//          node scripts/security/api-access.mjs
import { execFileSync } from 'node:child_process';

const { SUPABASE_URL: url, ANON_KEY: anonKey, SERVICE_KEY: serviceKey, DB_URL: dbUrl } = process.env;
if (!url || !anonKey || !serviceKey || !dbUrl) throw new Error('SUPABASE_URL, ANON_KEY, SERVICE_KEY and DB_URL are needed');
for (const u of [url, dbUrl]) {
  const host = new URL(u.replace(/^postgresql:/, 'http:')).hostname;
  if (!['127.0.0.1', 'localhost'].includes(host)) throw new Error('Local stack only: refusing ' + host);
}

const ANON_ALLOWED = new Set(['verify_certificate']);
const results = [];
let failures = 0;
function check(ok, name, detail = '') {
  results.push({ ok, name, detail });
  if (!ok) failures += 1;
  console.log(`${ok ? 'ok' : 'not ok'} ${results.length} - ${name}${!ok && detail ? `\n#   ${detail}` : ''}`);
}

function sql(query) {
  return execFileSync('psql', [dbUrl, '-X', '-qAt', '-v', 'ON_ERROR_STOP=1', '-c', query], { encoding: 'utf8' }).trim();
}
const sqlJson = (query) => JSON.parse(sql(`select coalesce(json_agg(t), '[]') from (${query}) t`) || '[]');

const keyHeaders = (key) => (key.startsWith('sb_') ? { apikey: key } : { apikey: key, Authorization: `Bearer ${key}` });
async function rest(path, { method = 'GET', token, key = anonKey, body } = {}) {
  const headers = { ...keyHeaders(key), 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${url}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { status: res.status, data };
}

// ---- People and Spaces -------------------------------------------------------------------------
const run = Date.now().toString(36);
async function makeUser(label) {
  const email = `qa-f19-${label}-${run}@example.test`;
  const password = `f19-${run}-${label}-local`;
  const made = await rest('/auth/v1/admin/users', { method: 'POST', key: serviceKey, body: { email, password, email_confirm: true } });
  if (made.status >= 300) throw new Error(`Making ${label} failed: HTTP ${made.status} ${JSON.stringify(made.data)}`);
  const signedIn = await rest('/auth/v1/token?grant_type=password', { method: 'POST', body: { email, password } });
  if (!signedIn.data?.access_token) throw new Error(`Signing in ${label} failed: HTTP ${signedIn.status}`);
  return { label, id: made.data.id, token: signedIn.data.access_token };
}

const people = {};
for (const label of ['aOwner', 'aAdmin', 'aMember', 'bOwner', 'bAdmin', 'bMember']) people[label] = await makeUser(label);
const spaceA = sql(`insert into public.spaces (slug, name, created_by) values ('f19-a-${run}', 'F19 A', '${people.aOwner.id}') returning id`);
const spaceB = sql(`insert into public.spaces (slug, name, created_by) values ('f19-b-${run}', 'F19 B', '${people.bOwner.id}') returning id`);
for (const [label, space, role] of [
  ['aOwner', spaceA, 'owner'], ['aAdmin', spaceA, 'admin'], ['aMember', spaceA, 'member'],
  ['bOwner', spaceB, 'owner'], ['bAdmin', spaceB, 'admin'], ['bMember', spaceB, 'member'],
]) {
  sql(`insert into public.memberships (space_id, user_id, role) values ('${space}', '${people[label].id}', '${role}')
       on conflict (user_id, space_id) do update set role = excluded.role, status = 'active'`);
}
const bOnly = [people.bOwner.id, people.bAdmin.id, people.bMember.id];
console.log(`# Space A ${spaceA}, Space B ${spaceB}`);

// ---- What to watch -----------------------------------------------------------------------------
const spaceTables = sqlJson(`
  select c.table_name as name from information_schema.columns c
    join information_schema.tables t on t.table_schema = c.table_schema and t.table_name = c.table_name
   where c.table_schema = 'public' and c.column_name = 'space_id' and t.table_type = 'BASE TABLE'
   order by 1`).map((r) => r.name);
const uuidColumns = sqlJson(`
  select c.table_name as t, c.column_name as c from information_schema.columns c
   where c.table_schema = 'public' and c.data_type = 'uuid' and c.column_name not in ('id', 'space_id')
     and c.table_name = any(array[${spaceTables.map((t) => `'${t}'`).join(',')}]::text[])`);

function snapshotB() {
  const parts = spaceTables.map((t) => `(select '${t}:' || count(*) || ':' || coalesce(md5(string_agg(x::text, '|' order by x::text)), '') from public.${t} x where x.space_id = '${spaceB}')`);
  parts.push(`(select 'profiles:' || coalesce(md5(string_agg(p::text, '|' order by p.id)), '') from public.profiles p where p.id = any(array['${bOnly.join("','")}']::uuid[]))`);
  return sql(`select concat_ws(E'\\n', ${parts.join(', ')})`);
}
const bList = `array['${bOnly.join("','")}']::uuid[]`;
const namingQuery = (() => {
  const byTable = {};
  for (const { t, c } of uuidColumns) (byTable[t] ||= []).push(c);
  const parts = Object.entries(byTable).map(([t, cols]) =>
    `select '${t}' as t, count(*) as n from public.${t} where space_id = '${spaceA}' and (${cols.map((c) => `${c} = any(${bList})`).join(' or ')})`);
  return parts.length ? `select t || ' (' || n || ')' from (${parts.join(' union all ')}) x where n > 0` : 'select null where false';
})();
function aRowsNamingB() {
  const out = sql(namingQuery);
  return out ? out.split('\n') : [];
}

// ---- 1. Reads ----------------------------------------------------------------------------------
for (const t of spaceTables) {
  for (const who of ['anon', 'aOwner', 'aMember']) {
    const res = await rest(`/rest/v1/${t}?select=space_id&space_id=eq.${spaceB}`, { token: who === 'anon' ? undefined : people[who].token });
    const leaked = Array.isArray(res.data) && res.data.length > 0;
    check(!leaked, `read: ${who === 'anon' ? 'anon' : `Space A ${who.slice(1).toLowerCase()}`} gets no Space B row from ${t}`, leaked ? `${res.data.length} rows` : '');
  }
}

// ---- 2. Calls aimed at Space B -----------------------------------------------------------------
const functions = sqlJson(`
  select p.proname as name, p.oid::regprocedure::text as sig,
         array(select a from unnest(coalesce(p.proargnames, array_fill(''::text, array[p.pronargs])), coalesce(p.proargmodes, array_fill('i'::\"char\", array[p.pronargs]))) as x(a, m) where m in ('i', 'b', 'v')) as args,
         array(select format_type(t, null) from unnest(p.proargtypes::oid[]) t) as types,
         p.pronargdefaults as defaults,
         has_function_privilege('authenticated', p.oid, 'EXECUTE') as members,
         has_function_privilege('anon', p.oid, 'EXECUTE') as anon
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.prosecdef
   order by 1`);

const today = new Date().toISOString().slice(0, 10);
function value(name, type, target) {
  const n = name.toLowerCase();
  if (type === 'uuid') {
    if (/space/.test(n)) return target.space;
    if (/^p_(user|member|mentor|one|two|actor|reviewer|voter|buddy)$/.test(n)) return target.person;
    return target.otherId;
  }
  if (type === 'uuid[]') return [target.otherId];
  if (/^(text|character varying)$/.test(type)) return /email/.test(n) ? `qa-f19-${run}@example.test` : 'f19';
  if (type === 'text[]') return ['f19'];
  if (type === 'date') return today;
  if (/^timestamp/.test(type)) return new Date().toISOString();
  if (/^time without/.test(type)) return '07:00:00';
  if (type === 'boolean') return true;
  if (/^(integer|bigint|smallint|numeric)$/.test(type)) return 1;
  if (type === 'integer[]') return [1];
  if (/^jsonb?$/.test(type)) return {};
  return null;
}

// Space B's own rows (any id that the call might use to reach Space B through a row, not a parameter).
const bRowId = sql(`select coalesce((select id::text from public.memberships where space_id = '${spaceB}' limit 1), gen_random_uuid()::text)`);
const targets = [
  { label: 'aimed at Space B', space: spaceB, person: people.bMember.id, otherId: bRowId },
  { label: 'own Space, Space B person', space: spaceA, person: people.bMember.id, otherId: bRowId },
];

const callable = functions.filter((f) => f.members && f.args.length === f.types.length && f.args.every(Boolean));
for (const target of targets) {
  for (const f of callable) {
    const before = snapshotB();
    const body = {};
    f.args.forEach((a, i) => { body[a] = value(a, f.types[i], target); });
    const res = await rest(`/rest/v1/rpc/${f.name}`, { method: 'POST', token: people.aOwner.token, body });
    const after = snapshotB();
    const naming = aRowsNamingB();
    const changed = before !== after;
    const why = changed ? `Space B changed: ${diff(before, after)}` : naming.length ? `Space A rows name a Space B person: ${naming.join(', ')}` : '';
    check(!changed && !naming.length, `call ${target.label}: ${f.sig} as Space A's owner leaves Space B alone`,
      `${why} (HTTP ${res.status} ${JSON.stringify(res.data)?.slice(0, 160)})`);
    if (naming.length) cleanA(naming);
  }
}
function diff(a, b) {
  const x = a.split('\n'); const y = b.split('\n');
  return x.map((l, i) => (l === y[i] ? null : l.split(':')[0])).filter(Boolean).join(', ');
}
function cleanA() {
  // Leave the next call a clean slate, so one finding isn't reported again for every later function.
  for (const { t, c } of uuidColumns) {
    try { sql(`delete from public.${t} where space_id = '${spaceA}' and ${c} = any(${bList})`); } catch { /* append-only table: leave it */ }
  }
}

// ---- 3. Anon -----------------------------------------------------------------------------------
// Called with real arguments, so PostgREST finds the function and then checks EXECUTE. Refused means
// PostgREST's own "permission denied for function", not an error raised from inside the body.
for (const f of functions.filter((f) => !ANON_ALLOWED.has(f.name) && f.args.length === f.types.length && f.args.every(Boolean))) {
  const before = snapshotB();
  const body = {};
  f.args.forEach((a, i) => { body[a] = value(a, f.types[i], targets[0]); });
  const res = await rest(`/rest/v1/rpc/${f.name}`, { method: 'POST', body });
  const refused = res.data?.code === '42501' && /permission denied for function/i.test(res.data?.message ?? '');
  const changed = before !== snapshotB();
  check(refused && !changed, `anon is refused ${f.sig}`, `HTTP ${res.status} ${JSON.stringify(res.data)?.slice(0, 160)}${changed ? ' and Space B changed' : ''}`);
}

console.log(`1..${results.length}`);
console.log(`# ${results.length - failures} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
