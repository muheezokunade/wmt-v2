// F-19 (#272): access tests through the real API, on the LOCAL Supabase stack only (`supabase start`
// in CI). It never reads a staging or production key: it takes the local demo keys that the CLI
// prints, and refuses any URL that isn't 127.0.0.1 or localhost.
//
// Three Spaces with different rules (F-20, #273): A (Lagos, lock 23:00, 80%), B (Los Angeles, lock
// 22:00, 60%, a pledge, no stand-in pardons) and C (Karachi, lock 01:00, 100%, community and money
// off). Each has an owner and an admin (both with the TOTP second step, F-10) and a member, and content in every table with a space_id. Every
// user signs in for a real JWT, and every call goes through PostgREST, the way the app makes it. Each
// Space attacks the next one (A to B, B to C, C to A), so every Space is tried both ways. One more
// person is a member of both A and B, with their own rows in B; the A-to-B checks keep those from A's
// other people, and their own token is tried against C. For each pair:
//   1. Reads: the attacking Space's people (and anon) get no row of the target Space from any table.
//   1b. Writes: they can't change, delete or add the target Space's rows through PostgREST.
//   2. Calls: the attacking Space's owner calls every SECURITY DEFINER function members may call, aimed
//      at the target Space (Space and person parameters filled with its own), then aimed at its own
//      Space with the target's people. After each call, the target Space's rows and its people's
//      profiles must be unchanged, and no row in the attacking Space may name a target-only person.
//   3. Anon: every SECURITY DEFINER function in public is refused to anon, apart from the allow-list.
// (F-19, #272, began this with two Spaces.)
//
// Usage: SUPABASE_URL=http://127.0.0.1:54321 ANON_KEY=... SERVICE_KEY=... DB_URL=postgresql://... \
//          node scripts/security/api-access.mjs
import { execFileSync } from 'node:child_process';
import { createHmac, randomBytes } from 'node:crypto';

const { SUPABASE_URL: url, ANON_KEY: anonKey, SERVICE_KEY: serviceKey, DB_URL: dbUrl } = process.env;
if (!url || !anonKey || !serviceKey || !dbUrl) throw new Error('SUPABASE_URL, ANON_KEY, SERVICE_KEY and DB_URL are needed');
for (const u of [url, dbUrl]) {
  const host = new URL(u.replace(/^postgresql:/, 'http:')).hostname;
  if (!['127.0.0.1', 'localhost'].includes(host)) throw new Error('Local stack only: refusing ' + host);
}

// The merch store (G-05b) sells to people without an account: what's on sale, and one receipt by its 128-bit code.
// M-68: whether an invite link works, by its 96-bit code, and the group's name.
// EVENTS: published events for the public pages, never with the Meet or WhatsApp links (as f19_anon_execute's allow-list).
const ANON_ALLOWED = new Set(['verify_certificate', 'store_catalogue', 'store_order', 'public_events', 'next_event', 'event_page', 'event_going', 'season_open', 'invite_status']);
const results = [];
let failures = 0;
function check(ok, name, detail = '') {
  results.push({ ok, name, detail });
  if (!ok) failures += 1;
  console.log(`${ok ? 'ok' : 'not ok'} ${results.length} - ${name}${!ok && detail ? `\n#   ${detail}` : ''}`);
}

function sql(query, { notices = false } = {}) {
  if (!notices) return execFileSync('psql', [dbUrl, '-X', '-qAt', '-v', 'ON_ERROR_STOP=1', '-c', query], { encoding: 'utf8' }).trim();
  const out = execFileSync('sh', ['-c', 'psql "$1" -X -qAt -v ON_ERROR_STOP=1 -c "$2" 2>&1', 'psql', dbUrl, query], { encoding: 'utf8' });
  return (out.match(/F19SEED (.*)/) || [null, out.trim()])[1];
}
// The row alias must not clash with a column name, or json_agg picks the column instead of the row.
const sqlJson = (query) => JSON.parse(sql(`select coalesce(json_agg(f19_row), '[]') from (${query}) f19_row`) || '[]');

const keyHeaders = (key) => (key.startsWith('sb_') ? { apikey: key } : { apikey: key, Authorization: `Bearer ${key}` });
async function rest(path, { method = 'GET', token, key = anonKey, body, prefer } = {}) {
  const headers = { ...keyHeaders(key), 'Content-Type': 'application/json', ...(prefer ? { Prefer: prefer } : {}) };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${url}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { status: res.status, data };
}

// ---- Nothing else writes while this runs --------------------------------------------------------------
// Each check compares a Space's rows before and after one call. The scheduled jobs write too
// (wmt-close-due-days runs every minute), and one landing between the two looked like a leak. So the jobs
// are paused first, on this throwaway database only: then any change was made by the call being checked.
sql('select cron.alter_job(jobid, active := false) from cron.job');
for (let i = 0; sql("select count(*) from cron.job_run_details where status in ('starting', 'running', 'connecting', 'sending')") !== '0'; i += 1) {
  if (i >= 60) throw new Error('A scheduled job is still running after a minute');
  await new Promise((done) => setTimeout(done, 1000));
}
if (sql('select count(*) from cron.job where active') !== '0') throw new Error('The scheduled jobs could not be paused');
console.log(`# ${sql('select count(*) from cron.job')} scheduled jobs paused`);

// ---- People and Spaces -------------------------------------------------------------------------
const run = Date.now().toString(36);
// RFC 6238 TOTP, 30-second steps, 6 digits, SHA-1 (what Supabase Auth uses), as in mfa-api.mjs.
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

// F-10 (#307): an owner or admin counts as a member until their token says aal2. Owners and admins
// here enroll a TOTP factor and pass a challenge, the way they sign in to the admin pages, so the
// suite tests what a real owner or admin can reach. Members keep their password (aal1) token.
async function secondStep(label, token) {
  const enrolled = await rest('/auth/v1/factors', { method: 'POST', token, body: { factor_type: 'totp', friendly_name: `f19-${label}-${run}` } });
  const factor = enrolled.data?.id;
  const secret = enrolled.data?.totp?.secret;
  if (!factor || !secret) throw new Error(`Enrolling TOTP for ${label} failed: HTTP ${enrolled.status}`);
  const challenge = await rest(`/auth/v1/factors/${factor}/challenge`, { method: 'POST', token, body: {} });
  const verified = await rest(`/auth/v1/factors/${factor}/verify`, { method: 'POST', token,
    body: { challenge_id: challenge.data?.id, code: totp(secret) } });
  if (!verified.data?.access_token) throw new Error(`The TOTP step for ${label} failed: HTTP ${verified.status}`);
  return verified.data.access_token;
}

async function makeUser(label, { aal2 = false } = {}) {
  const email = `qa-f19-${label}-${run}@example.test`;
  const password = randomBytes(24).toString('base64url'); // made fresh each run, never stored
  const made = await rest('/auth/v1/admin/users', { method: 'POST', key: serviceKey, body: { email, password, email_confirm: true } });
  if (made.status >= 300) throw new Error(`Making ${label} failed: HTTP ${made.status} ${JSON.stringify(made.data)}`);
  const signedIn = await rest('/auth/v1/token?grant_type=password', { method: 'POST', body: { email, password } });
  if (!signedIn.data?.access_token) throw new Error(`Signing in ${label} failed: HTTP ${signedIn.status}`);
  const token = aal2 ? await secondStep(label, signedIn.data.access_token) : signedIn.data.access_token;
  return { label, id: made.data.id, token };
}

const SPACES = {
  A: { zone: 'Africa/Lagos', lock: '23:00', standard: 80, extra: '' },
  B: { zone: 'America/Los_Angeles', lock: '22:00', standard: 60, extra: ', miss_pledge_kobo = 500, standin_pardon = false, leave_credits_per_month = 2, leave_credits_max = 4' },
  C: { zone: 'Asia/Karachi', lock: '01:00', standard: 100, extra: ', module_community = false, module_money = false, leave_credits_per_month = 0, leave_credits_max = 0' },
};
const spaces = {};
for (const [key, rules] of Object.entries(SPACES)) {
  const k = key.toLowerCase();
  const owner = await makeUser(`${k}Owner`, { aal2: true });
  const admin = await makeUser(`${k}Admin`, { aal2: true });
  const member = await makeUser(`${k}Member`);
  const id = sql(`insert into public.spaces (slug, name, created_by) values ('f20-${k}-${run}', 'F20 ${key}', '${owner.id}') returning id`);
  sql(`insert into public.space_settings (space_id) values ('${id}') on conflict (space_id) do nothing`);
  sql(`update public.space_settings set default_time_zone = '${rules.zone}', use_member_time_zone = false, lock_time = '${rules.lock}',
         daily_standard_pct = ${rules.standard}${rules.extra} where space_id = '${id}'`);
  for (const [who, role] of [[owner, 'owner'], [admin, 'admin'], [member, 'member']]) {
    sql(`insert into public.memberships (space_id, user_id, role) values ('${id}', '${who.id}', '${role}')
         on conflict (user_id, space_id) do update set role = excluded.role, status = 'active'`);
  }
  spaces[key] = { key, id, owner, admin, member, people: { Owner: owner, Admin: admin, Member: member }, ids: [owner.id, admin.id, member.id] };
  console.log(`# Space ${key} ${id} (${rules.zone}, lock ${rules.lock}, ${rules.standard}%)`);
}

// ---- A member in two Spaces (F-20, #273) ---------------------------------------------------------
// One person who is a member of Space A and of Space B. They are not in either Space's `ids`, so the
// "rows naming a target-only person" check doesn't count their own, legitimate rows. Their rows in
// Space B are copied from Space B's member below, so the A-to-B checks must also keep those away from
// Space A's other people, and their own token is tried against Space C at the end.
const dual = await makeUser('dualMember');
for (const S of [spaces.A, spaces.B]) {
  sql(`insert into public.memberships (space_id, user_id, role) values ('${S.id}', '${dual.id}', 'member')
       on conflict (user_id, space_id) do update set role = 'member', status = 'active'`);
}
console.log(`# Two-Space member ${dual.id} (member of A and B)`);

// ---- Admin rights are real ---------------------------------------------------------------------
// F-10 (#307): an owner or admin counts as a member until their token says aal2. Without that, every
// owner and admin check below would only test member-level access and pass for the wrong reason. So
// each Space's owner and admin must first be able to do an admin action in their own Space.
const claimsOf = (token) => JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
for (const S of Object.values(spaces)) {
  for (const who of ['Owner', 'Admin']) {
    const token = S.people[who].token;
    check(claimsOf(token).aal === 'aal2', `Space ${S.key} ${who.toLowerCase()} has passed the second step (aal2)`, `aal ${claimsOf(token).aal}`);
    const made = await rest('/rest/v1/rpc/create_family', { method: 'POST', token, body: { p_space: S.id, p_name: `F19 ${S.key} ${who}` } });
    check(made.status === 200, `Space ${S.key} ${who.toLowerCase()} can do an admin action in their own Space (create_family)`,
      `HTTP ${made.status} ${JSON.stringify(made.data)?.slice(0, 160)}`);
  }
}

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

// ---- Content in every Space ------------------------------------------------------------------
// One row per Space table in each Space, written as the database owner, so the read and write checks
// below have something to leak. Triggers and foreign keys are skipped where the role allows it
// (session_replication_role), because the row only has to exist. Tables that refuse a row anyway
// (a check constraint, say) are listed, so the coverage is visible.
function seed(B, BP) {
  return sql(`
create function pg_temp.f19_try(t text, fill_all boolean, last_lit boolean) returns text language plpgsql as $f$
declare cols text := ''; vals text := ''; c record; v text; checks text; lits text[];
begin
  select string_agg(pg_get_constraintdef(oid), ' ') into checks from pg_constraint
   where conrelid = ('public.' || quote_ident(t))::regclass and contype = 'c';
  for c in
    select a.attname as name, a.attnum, a.atttypid::regtype as typ, ty.typtype, ty.typcategory, a.attnotnull,
           ad.adbin is not null as has_default, a.attidentity <> '' or a.attgenerated <> '' as auto,
           (select format('(select r.%I from %s r %s limit 1)', fa.attname, fk.confrelid::regclass,
                     case when exists (select 1 from pg_attribute s where s.attrelid = fk.confrelid and s.attname = 'space_id' and not s.attisdropped)
                          then format('where r.space_id = %L', '${B}') else '' end)
              from pg_constraint fk
              join pg_attribute fa on fa.attrelid = fk.confrelid and fa.attnum = fk.confkey[array_position(fk.conkey, a.attnum)]
             where fk.conrelid = a.attrelid and fk.contype = 'f' and a.attnum = any(fk.conkey)
             order by array_length(fk.conkey, 1) desc limit 1) as fk_pick
      from pg_attribute a join pg_type ty on ty.oid = a.atttypid
      left join pg_attrdef ad on ad.adrelid = a.attrelid and ad.adnum = a.attnum
     where a.attrelid = ('public.' || quote_ident(t))::regclass and a.attnum > 0 and not a.attisdropped
     order by a.attnum
  loop
    continue when c.auto or (c.name <> 'space_id' and c.has_default and not fill_all)
               or (c.name <> 'space_id' and not c.attnotnull and not fill_all)
               or (c.has_default and c.name in ('id', 'created_at', 'updated_at'));
    select array_agg(m[1]) into lits
      from regexp_matches(coalesce(checks, ''), '\\m' || c.name || '\\M[^'']{0,60}?ARRAY\\[([^\\]]*)\\]', 'g') r(m0)
      cross join lateral regexp_matches(r.m0[1], '''([^'']*)''', 'g') m;
    if lits is null then
      select array_agg(m[1]) into lits from regexp_matches(coalesce(checks, ''), '\\m' || c.name || '\\M\\s*=\\s*''([^'']*)''', 'g') m;
    end if;
    v := case
      when c.name = 'space_id' then quote_literal('${B}') || '::uuid'
      -- Any person in a Space B row is Space B's member, never someone picked from all profiles.
      when c.fk_pick ~ ' (public\\.)?profiles r |auth\\.users' then quote_literal('${BP}') || '::uuid'
      when c.fk_pick is not null then c.fk_pick
      when c.typ = 'uuid'::regtype and c.name ~ '(user|member|person|actor|owner|by|mentor|buddy|voter|reviewer|author)' then quote_literal('${BP}') || '::uuid'
      when c.typtype = 'e' then format('(enum_range(null::%s))[1]', c.typ)
      when c.typ = 'uuid'::regtype then 'gen_random_uuid()'
      when c.typcategory = 'A' then format('''{}''::%s', c.typ)
      when c.typcategory = 'S' and lits is not null then quote_literal(case when last_lit then lits[cardinality(lits)] else lits[1] end)
      when c.typcategory = 'S' then quote_literal('f19-' || substr(md5(random()::text), 1, 8))
      when c.typcategory = 'N' then '1'
      when c.typ = 'boolean'::regtype then 'false'
      when c.typ = 'date'::regtype and c.name ~ 'month' then 'date_trunc(''month'', current_date)::date'
      when c.typ = 'date'::regtype then format('current_date + %s', c.attnum)
      when c.typcategory = 'D' then format('(now() + interval ''%s minutes'')::%s', c.attnum, c.typ)
      when c.typ in ('time without time zone'::regtype, 'time with time zone'::regtype) then format('(time ''06:00'' + interval ''%s minutes'')', c.attnum)
      when c.typ = 'interval'::regtype then quote_literal('1 day') || '::interval'
      when c.typ in ('json'::regtype, 'jsonb'::regtype) then format('''{}''::%s', c.typ)
      else format('null::%s', c.typ) end;
    cols := cols || case when cols = '' then '' else ', ' end || quote_ident(c.name);
    vals := vals || case when vals = '' then '' else ', ' end || v;
  end loop;
  execute format('insert into public.%I (%s) values (%s)', t, cols, vals);
  return null;
exception when others then return left(sqlerrm, 90);
end $f$;
do $seed$
declare
  t text; ok int := 0; missed text[]; replica boolean := true; err text; done boolean;
  todo text[] := array[${spaceTables.map((x) => `'${x}'`).join(',')}]::text[]; left_over text[]; pass int; variant int;
begin
  begin perform set_config('session_replication_role', 'replica', true);
  exception when others then replica := false; end;
  -- Defaults such as auth.uid() fill in as Space B's member.
  perform set_config('request.jwt.claims', json_build_object('sub', '${BP}', 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', '${BP}', true);
  for pass in 1..5 loop
    left_over := '{}'; missed := '{}';
    foreach t in array todo loop
      execute format('select exists (select 1 from public.%I where space_id = %L)', t, '${B}') into done;
      if done then ok := ok + 1; continue; end if;
      err := null;
      for variant in 0..3 loop
        err := pg_temp.f19_try(t, variant in (1, 3), variant >= 2);
        exit when err is null;
      end loop;
      if err is null then ok := ok + 1;
      else left_over := left_over || t; missed := missed || (t || ': ' || err); end if;
    end loop;
    todo := left_over;
    exit when cardinality(todo) = 0;
  end loop;
  raise notice 'F19SEED %', json_build_object('seeded', ok, 'of', ${spaceTables.length}, 'replica', replica, 'missed', missed);
end $seed$;`, { notices: true });
}
// The tables the generic filler can't satisfy (check constraints, triggers, two-person rows), by hand.
// Each insert stands alone, so one refusal doesn't stop the rest, and the result lists both.
function seedByHand(V, zone) {
  const one = (name, body) => `
  if not exists (select 1 from public.${name} where space_id = b) then
    begin ${body} ok := ok || '${name}'::text;
    exception when others then bad := bad || ('${name}: ' || left(sqlerrm, 90)); end;
  end if;`;
  return sql(`
do $hand$
declare
  b uuid := '${V.id}'; m uuid := '${V.member.id}'; o uuid := '${V.owner.id}'; tz text := '${zone}';
  today date := (now() at time zone '${zone}')::date; ok text[] := '{}'; bad text[] := '{}';
  v_task uuid; v_item uuid; v_circle uuid; abc text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
begin
  perform set_config('request.jwt.claims', json_build_object('sub', m, 'role', 'authenticated')::text, true);
  ${one('tasks', `insert into public.tasks (space_id, owner_id, goal_id, title, effective_from)
      values (b, m, (select id from public.goals where space_id = b limit 1), 'F20 action', today - 1);`)}
  select id into v_task from public.tasks where space_id = b limit 1;
  ${one('task_days', `insert into public.task_days (space_id, task_id, owner_id, day, done, ticked_at, mutation_id)
      values (b, v_task, m, today, true, now(), gen_random_uuid());`)}
  ${one('comeback_plans', `insert into public.comeback_plans (space_id, user_id, start_day, end_day, task_ids)
      values (b, m, today + 10, today + 12, array[v_task]);`)}
  ${one('pauses', `insert into public.pauses (space_id, user_id, start_day, end_day) values (b, m, today + 40, today + 46);`)}
  ${one('miss_items', `insert into public.miss_items (space_id, owner_id, member_id, day, kind, due_at, amount_kobo)
      values (b, m, m, today - 3, 'donation', now() + interval '1 day', 500);`)}
  select id into v_item from public.miss_items where space_id = b limit 1;
  ${one('extension_requests', `insert into public.extension_requests (space_id, user_id, kind, miss_item_id, reason, deadline)
      values (b, m, 'donation', v_item, 'F20 test', now() + interval '1 day');`)}
  ${one('buddy_pairs', `insert into public.buddy_pairs (space_id, family_id, member_a, member_b, started_on)
      values (b, (select id from public.buddy_families where space_id = b limit 1), least(o, m), greatest(o, m), today);`)}
  ${one('certificates', `insert into public.certificates (space_id, user_id, kind, subject, title, code)
      values (b, m, 'belt', 'f20', 'F20 certificate',
              'WMT-' || (select string_agg(substr(abc, 1 + floor(random() * 32)::int, 1), '') from generate_series(1, 4))
              || '-' || (select string_agg(substr(abc, 1 + floor(random() * 32)::int, 1), '') from generate_series(1, 2)));`)}
  ${one('quran_focus_notes', `insert into public.quran_focus_notes (space_id, user_id, ayah, body) values (b, m, '1:1', 'F20 note');`)}
  ${one('coach_sessions', `insert into public.coach_sessions (space_id, user_id, month) values (b, m, date_trunc('month', today)::date);`)}
  ${one('coach_turns', `insert into public.coach_turns (id, session_id, space_id, user_id, said)
      select gen_random_uuid(), c.id, b, m, 'F20 words' from public.coach_sessions c where c.space_id = b limit 1;`)}
  ${one('quran_hifdh_logs', `insert into public.quran_hifdh_logs (id, space_id, user_id, day, portion, units, unit, firmness)
      values (gen_random_uuid(), b, m, today, 'Al-Fatiha', 7, 'ayahs', 3);`)}
  ${one('quran_revision_ayahs', `insert into public.quran_revision_ayahs (space_id, user_id, ayah_key, page) values (b, m, '1:2', 1);`)}
  select id into v_circle from public.quran_circles where space_id = b limit 1;
  begin
    insert into public.quran_circle_members (circle_id, space_id, user_id, status, role, joined_on)
    values (v_circle, b, m, 'active', 'member', today), (v_circle, b, o, 'active', 'checker', today)
    on conflict (circle_id, user_id) do update set status = 'active';
  exception when others then bad := bad || ('quran_circle_members: ' || left(sqlerrm, 90)); end;
  ${one('quran_recitations', `insert into public.quran_recitations (circle_id, space_id, member_id, checker_id, portion)
      values (v_circle, b, m, o, 'Al-Fatiha');`)}
  ${one('quran_peer_notes', `insert into public.quran_peer_notes (circle_id, space_id, sender_id, recipient_id, kind, body)
      values (v_circle, b, o, m, 'encouragement', 'F20 note');`)}
  raise notice 'F19SEED %', json_build_object('by_hand', ok, 'refused', bad);
end $hand$;`, { notices: true });
}
for (const V of Object.values(spaces)) {
  console.log(`# Space ${V.key} content: ${seed(V.id, V.member.id)}`);
  console.log(`# Space ${V.key} content by hand: ${seedByHand(V, SPACES[V.key].zone)}`);
}
// The two-Space member's own rows in Space B: Space B's member's rows, copied with their person
// columns set to the two-Space member. Each table stands alone; the result lists both.
{
  const byTable = {};
  for (const { t, c } of uuidColumns) (byTable[t] ||= []).push(c);
  const copies = Object.entries(byTable).map(([t, cols]) => `
  begin
    insert into public.${t}
    select (jsonb_populate_record(null::public.${t}, to_jsonb(x)
             || case when to_jsonb(x) ? 'id' then jsonb_build_object('id', gen_random_uuid()) else '{}'::jsonb end
             ${cols.map((c) => `|| case when x.${c} = m then jsonb_build_object('${c}', d) else '{}'::jsonb end`).join('\n             ')})).*
      from public.${t} x where x.space_id = b and (${cols.map((c) => `x.${c} = m`).join(' or ')});
    if found then ok := ok || '${t}'::text; end if;
  exception when others then bad := bad || ('${t}: ' || left(sqlerrm, 60)); end;`).join('');
  console.log(`# Two-Space member's rows in Space B: ${sql(`
do $dual$
declare b uuid := '${spaces.B.id}'; m uuid := '${spaces.B.member.id}'; d uuid := '${dual.id}'; ok text[] := '{}'; bad text[] := '{}';
begin
  begin perform set_config('session_replication_role', 'replica', true); exception when others then null; end;
  ${copies}
  raise notice 'F19SEED %', json_build_object('copied', ok, 'refused', bad);
end $dual$;`, { notices: true })}`);
}
const unseeded = sqlJson(`select t, count(*) filter (where n = 0) as empty from (
    select t, (xpath('/row/n/text()', query_to_xml(format('select count(*) as n from public.%I where space_id = %L', t, s), false, true, '')))[1]::text::int as n
      from unnest(array[${spaceTables.map((t) => `'${t}'`).join(',')}]::text[]) t, unnest(array['${Object.values(spaces).map((x) => x.id).join("','")}']::uuid[]) s) x
  group by t having count(*) filter (where n = 0) > 0 order by t`);
console.log(`# Tables with no content in some Space: ${unseeded.length ? unseeded.map((r) => `${r.t} (${r.empty})`).join(', ') : 'none'}`);

function snapshot(V) {
  const parts = spaceTables.map((t) => `(select '${t}:' || count(*) || ':' || coalesce(md5(string_agg(x::text, '|' order by x::text)), '') from public.${t} x where x.space_id = '${V.id}')`);
  parts.push(`(select 'profiles:' || coalesce(md5(string_agg(p::text, '|' order by p.id)), '') from public.profiles p where p.id = any(array['${V.ids.join("','")}']::uuid[]))`);
  // concat_ws takes at most 100 arguments, and there are nearly that many Space tables: join them in groups of 50, in order.
  const groups = [];
  for (let i = 0; i < parts.length; i += 50) groups.push(`concat_ws(E'\\n', ${parts.slice(i, i + 50).join(', ')})`);
  return sql(`select concat_ws(E'\\n', ${groups.join(', ')})`);
}
const idList = (V) => `array['${V.ids.join("','")}']::uuid[]`;
// Rows of the attacking Space A that name one of the target Space V's people.
function rowsNaming(A, V) {
  const byTable = {};
  for (const { t, c } of uuidColumns) (byTable[t] ||= []).push(c);
  const parts = Object.entries(byTable).map(([t, cols]) =>
    `select '${t}' as t, count(*) as n from public.${t} where space_id = '${A.id}' and (${cols.map((c) => `${c} = any(${idList(V)})`).join(' or ')})`);
  if (!parts.length) return [];
  const out = sql(`select t || ' (' || n || ')' from (${parts.join(' union all ')}) x where n > 0`);
  return out ? out.split('\n') : [];
}
function diff(a, b) {
  const x = a.split('\n'); const y = b.split('\n');
  return x.map((l, i) => (l === y[i] ? null : l.split(':')[0])).filter(Boolean).join(', ');
}
function resetExtras(V, t) {
  // A leaked insert leaves an extra row; remove extras so later checks start clean.
  try { sql(`delete from public.${t} x where space_id = '${V.id}' and ctid <> (select min(ctid) from public.${t} where space_id = '${V.id}')`); } catch { /* leave it */ }
}
function cleanNaming(A, V) {
  // Leave the next call a clean slate, so one finding isn't reported again for every later function.
  for (const { t, c } of uuidColumns) {
    try { sql(`delete from public.${t} where space_id = '${A.id}' and ${c} = any(${idList(V)})`); } catch { /* append-only table: leave it */ }
  }
}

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
const callable = functions.filter((f) => f.members && f.args.length === f.types.length && f.args.every(Boolean));
const targetsFor = (A, V) => {
  // The target Space's own rows (any id that the call might use to reach it through a row, not a parameter).
  const rowId = sql(`select coalesce((select id::text from public.memberships where space_id = '${V.id}' limit 1), gen_random_uuid()::text)`);
  return [
    { label: `aimed at Space ${V.key}`, space: V.id, person: V.member.id, otherId: rowId },
    { label: `own Space, Space ${V.key} person`, space: A.id, person: V.member.id, otherId: rowId },
  ];
};

async function attack(A, V) {
  const whoName = (who) => (who === 'anon' ? 'anon' : `Space ${A.key} ${who.toLowerCase()}`);
  const tokenOf = (who) => (who === 'anon' ? undefined : A.people[who].token);

  // ---- 1. Reads --------------------------------------------------------------------------------
  for (const t of spaceTables) {
    for (const who of ['anon', 'Owner', 'Admin', 'Member']) {
      if (who === 'anon' && A.key !== 'A') continue;   // anon is the same caller every round
      const res = await rest(`/rest/v1/${t}?select=space_id&space_id=eq.${V.id}`, { token: tokenOf(who) });
      const leaked = Array.isArray(res.data) && res.data.length > 0;
      check(!leaked, `read: ${whoName(who)} gets no Space ${V.key} row from ${t}`, leaked ? `${res.data.length} rows` : '');
    }
  }

  // ---- 1b. Table writes aimed at the target Space ------------------------------------------------
  // Straight through PostgREST, as each of the attacking Space's people: change the target's rows,
  // delete them, and add a row to it. The target must come out of each try unchanged.
  for (const t of spaceTables) {
    for (const who of ['Owner', 'Admin', 'Member']) {
      const token = tokenOf(who);
      const before = snapshot(V);
      const row = sqlJson(`select to_jsonb(x) - 'id' as r from public.${t} x where space_id = '${V.id}' limit 1`)[0]?.r;
      const tries = [
        ['update', await rest(`/rest/v1/${t}?space_id=eq.${V.id}`, { method: 'PATCH', token, body: { space_id: V.id }, prefer: 'return=representation' })],
        ['delete', await rest(`/rest/v1/${t}?space_id=eq.${V.id}`, { method: 'DELETE', token, prefer: 'return=representation' })],
      ];
      if (row) tries.push(['insert', await rest(`/rest/v1/${t}`, { method: 'POST', token, body: row, prefer: 'return=representation' })]);
      const after = snapshot(V);
      const wrote = tries.filter(([, r]) => r.status < 300 && Array.isArray(r.data) && r.data.length > 0).map(([k]) => k);
      check(before === after && !wrote.length, `write: ${whoName(who)} can't change, delete or add Space ${V.key} rows in ${t}`,
        `${wrote.join(', ') || `Space ${V.key} changed: ${diff(before, after)}`}`);
      if (before !== after || wrote.includes('insert')) resetExtras(V, t);
    }
  }

  // ---- 2. Calls aimed at the target Space --------------------------------------------------------
  for (const target of targetsFor(A, V)) {
    for (const f of callable) {
      const before = snapshot(V);
      const body = {};
      f.args.forEach((a, i) => { body[a] = value(a, f.types[i], target); });
      const res = await rest(`/rest/v1/rpc/${f.name}`, { method: 'POST', token: A.owner.token, body });
      const after = snapshot(V);
      const naming = rowsNaming(A, V);
      const changed = before !== after;
      const why = changed ? `Space ${V.key} changed: ${diff(before, after)}`
        : naming.length ? `Space ${A.key} rows name a Space ${V.key} person: ${naming.join(', ')}` : '';
      check(!changed && !naming.length, `call ${target.label}: ${f.sig} as Space ${A.key}'s owner leaves Space ${V.key} alone`,
        `${why} (HTTP ${res.status} ${JSON.stringify(res.data)?.slice(0, 160)})`);
      if (naming.length) cleanNaming(A, V);
    }
  }
}

for (const [a, v] of [['A', 'B'], ['B', 'C'], ['C', 'A']]) {
  console.log(`# ---- Space ${a} tries to reach Space ${v}`);
  await attack(spaces[a], spaces[v]);
}

// ---- The member in two Spaces, on their own ---------------------------------------------------------
console.log('# ---- The two-Space member');
{
  const mine = await rest(`/rest/v1/memberships?select=space_id&user_id=eq.${dual.id}&status=eq.active`, { token: dual.token });
  const seen = new Set((Array.isArray(mine.data) ? mine.data : []).map((r) => r.space_id));
  check(seen.has(spaces.A.id) && seen.has(spaces.B.id), 'two-Space member sees their own memberships in Space A and Space B',
    `HTTP ${mine.status} ${JSON.stringify(mine.data)?.slice(0, 160)}`);
  const C = spaces.C;
  for (const t of spaceTables) {
    const res = await rest(`/rest/v1/${t}?select=space_id&space_id=eq.${C.id}`, { token: dual.token });
    const leaked = Array.isArray(res.data) && res.data.length > 0;
    check(!leaked, `read: the two-Space member gets no Space C row from ${t}`, leaked ? `${res.data.length} rows` : '');
  }
  for (const t of spaceTables) {
    const before = snapshot(C);
    const row = sqlJson(`select to_jsonb(x) - 'id' as r from public.${t} x where space_id = '${C.id}' limit 1`)[0]?.r;
    const tries = [
      ['update', await rest(`/rest/v1/${t}?space_id=eq.${C.id}`, { method: 'PATCH', token: dual.token, body: { space_id: C.id }, prefer: 'return=representation' })],
      ['delete', await rest(`/rest/v1/${t}?space_id=eq.${C.id}`, { method: 'DELETE', token: dual.token, prefer: 'return=representation' })],
    ];
    if (row) tries.push(['insert', await rest(`/rest/v1/${t}`, { method: 'POST', token: dual.token, body: row, prefer: 'return=representation' })]);
    const after = snapshot(C);
    const wrote = tries.filter(([, r]) => r.status < 300 && Array.isArray(r.data) && r.data.length > 0).map(([k]) => k);
    check(before === after && !wrote.length, `write: the two-Space member can't change, delete or add Space C rows in ${t}`,
      `${wrote.join(', ') || `Space C changed: ${diff(before, after)}`}`);
    if (before !== after || wrote.includes('insert')) resetExtras(C, t);
  }
  // Calls aimed at Space C, from each of the two Spaces they belong to.
  for (const home of [spaces.A, spaces.B]) {
    const target = { label: `aimed at Space C from Space ${home.key}`, space: C.id, person: C.member.id, otherId: targetsFor(home, C)[0].otherId };
    for (const f of callable) {
      const before = snapshot(C);
      const body = {};
      f.args.forEach((a, i) => { body[a] = value(a, f.types[i], target); });
      const res = await rest(`/rest/v1/rpc/${f.name}`, { method: 'POST', token: dual.token, body });
      const changed = before !== snapshot(C);
      check(!changed, `call ${target.label}: ${f.sig} as the two-Space member leaves Space C alone`,
        changed ? `Space C changed (HTTP ${res.status} ${JSON.stringify(res.data)?.slice(0, 160)})` : '');
    }
  }
}

// ---- 3. Anon -----------------------------------------------------------------------------------
// Called with real arguments, so PostgREST finds the function and then checks EXECUTE. Refused means
// PostgREST's own "permission denied for function", not an error raised from inside the body.
const anonTarget = targetsFor(spaces.A, spaces.B)[0];
for (const f of functions.filter((f) => !ANON_ALLOWED.has(f.name) && f.args.length === f.types.length && f.args.every(Boolean))) {
  const before = snapshot(spaces.B);
  const body = {};
  f.args.forEach((a, i) => { body[a] = value(a, f.types[i], anonTarget); });
  const res = await rest(`/rest/v1/rpc/${f.name}`, { method: 'POST', body });
  const refused = res.data?.code === '42501' && /permission denied for function/i.test(res.data?.message ?? '');
  const changed = before !== snapshot(spaces.B);
  check(refused && !changed, `anon is refused ${f.sig}`, `HTTP ${res.status} ${JSON.stringify(res.data)?.slice(0, 160)}${changed ? ' and Space B changed' : ''}`);
}

console.log(`1..${results.length}`);
console.log(`# ${results.length - failures} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
