// LOAD-STAGING level A (docs/launch/load-1000-staging.md), the traffic: each of the 1,000 made-up members opens Today, ticks
// one action and opens Today again, spread over MINUTES, through LOAD_POOL connections. On the rules' clock it is 22:30 to
// 22:59 Lagos on 10 March 2027, before the made-up 11pm close (close.sql).
//
//   DB_URL=… RUN_TAG=<tag> MINUTES=10 node scripts/load/staging/traffic.cjs        (after seed.sql, before close.sql)
//
// It never seeds, closes or deletes. Each call is made as the member, as the app's own API makes it (role authenticated, their
// own id), for 5 s at most. It stops itself, and fails, on the plan's limits, checked every half minute and at the end:
//   * more than 5% of calls failed;  * Today's 95th percentile over 5 s in the last 2 minutes;
//   * the database over 450 MB;      * more than 50 connections in use.
// It passes only when Today and the tick are under 1,000 ms at the 95th percentile, nothing failed, and every tick is there
// once. It prints counts, times and error codes: no id, name or row.
const { createHash } = require('node:crypto');
const { setTimeout: sleep } = require('node:timers/promises');
const { Pool } = require('pg');

const PRODUCTION = 'hnrqxljywcecfucvtyrh';
const LIMITS = { failed: 0.05, slowToday: 5000, mb: 450, connections: 50, pass: 1000 };
const DAY = '2027-03-10';

const env = process.env;
const tag = env.RUN_TAG || '';
const minutes = Number(env.MINUTES || 10);
const poolSize = Number(env.LOAD_POOL || 15);
const members = 1000;
if (!/^[a-z0-9]{4,24}$/.test(tag)) throw new Error('RUN_TAG: 4 to 24 lowercase letters and digits');
if (!(minutes > 0 && minutes <= 30)) throw new Error('MINUTES: up to 30');
if (!(Number.isInteger(poolSize) && poolSize >= 1 && poolSize <= 15)) throw new Error('LOAD_POOL: 1 to 15');
if (!env.DB_URL || env.DB_URL.includes(PRODUCTION)) throw new Error('Staging or a throwaway local database only');
const url = new URL(env.DB_URL);
const local = ['127.0.0.1', 'localhost'].includes(url.hostname);
url.search = '';
const uuid = (text) => createHash('md5').update(text).digest('hex').replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
const space = uuid('load-space-' + tag);
// As psql's sslmode=require: encrypted, without Supabase's own certificate authority installed here.
const pool = new Pool({ connectionString: url.href, max: poolSize, ssl: local ? false : { rejectUnauthorized: false } });
pool.on('error', () => {}); // An idle connection dropped by the pooler: the next call opens another, or fails and is counted.

const calls = []; // { op, at, ms, code }
let stopped = '';
const p95 = (values) => [...values].sort((a, b) => a - b)[Math.max(0, Math.ceil(values.length * 0.95) - 1)] ?? 0;

/** One call as the app makes it, timed from asking for a connection to the answer being saved. */
async function call(op, n, clock, query, values, expected) {
  const at = Date.now();
  let code = null;
  try {
    const db = await pool.connect();
    let broken;
    try {
      await db.query('begin');
      await db.query(`select set_config('statement_timeout', '5s', true), set_config('lock_timeout', '2s', true),
        set_config('wmt.test_now', $1, true), set_config('request.jwt.claims', $2, true), set_config('role', 'authenticated', true)`,
      [`${DAY} ${clock}+01`, JSON.stringify({ sub: uuid(`load-person-${tag}-${n}`), role: 'authenticated' })]);
      const { rows } = await db.query(query, values);
      if (rows[0]?.value !== expected) throw Object.assign(new Error('wrong answer'), { code: 'WRONG' });
      await db.query('commit');
    } catch (error) {
      await db.query('rollback').catch((e) => { broken = e; });
      throw error;
    } finally {
      db.release(broken);
    }
  } catch (error) {
    code = error.code || 'UNKNOWN';
  }
  calls.push({ op, at, ms: Date.now() - at, code });
}

async function guard() {
  const failed = calls.filter((c) => c.code).length;
  if (calls.length >= 20 && failed / calls.length > LIMITS.failed) return 'more than 5% of calls failed';
  const recent = calls.filter((c) => c.op === 'today' && c.at > Date.now() - 120_000).map((c) => c.ms);
  if (recent.length >= 20 && p95(recent) > LIMITS.slowToday) return "Today's 95th percentile is over 5 s";
  const { rows: [r] } = await pool.query(`select (pg_database_size(current_database()) / 1048576)::integer as mb,
    (select count(*)::integer from pg_stat_activity where datname = current_database()) as connections`);
  size.push(r.mb); used.push(r.connections);
  if (r.mb > LIMITS.mb) return 'the database is over 450 MB';
  if (r.connections > LIMITS.connections) return 'more than 50 connections are in use';
  return '';
}
const size = [];
const used = [];

async function main() {
  const { rows: [here] } = await pool.query(`select
      (select count(*)::integer from public.memberships m join public.spaces s on s.id = m.space_id where s.id = $1 and s.slug = $2) as members,
      (select count(*)::integer from public.task_days where space_id = $1 and day = $3) as ticked`, [space, 'load-' + tag, DAY]);
  if (here.members !== members || here.ticked !== 0) throw new Error('Seed first: the made-up Space for this tag is not here, or its day is already ticked');
  const tasks = new Map((await pool.query(`select owner_id, id from public.tasks where space_id = $1 and title = 'Action 1'`, [space])).rows.map((r) => [r.owner_id, r.id]));
  if (tasks.size !== members) throw new Error('Seed first: an action is missing');

  const length = minutes * 60_000;
  console.log(`LOAD-STAGING traffic: ${members} members over ${minutes} min, ${poolSize} connections`);
  const began = Date.now();
  let over = false;
  const watch = (async () => {
    while (!over && !stopped) {
      stopped = await guard().catch(() => 'the guard could not read the database');
      for (let i = 0; i < 30 && !over && !stopped; i += 1) await sleep(1000);
    }
  })();
  const visits = [];
  for (let n = 1; n <= members && !stopped; n += 1) {
    // From nobody at the start to twice the average at the end, as people do before a deadline (L-02's "rush").
    const due = began + length * Math.sqrt(n / members);
    if (due > Date.now()) await sleep(due - Date.now());
    const clock = `22:${String(30 + Math.min(29, Math.floor((30 * (Date.now() - began)) / length))).padStart(2, '0')}`;
    const task = tasks.get(uuid(`load-person-${tag}-${n}`));
    visits.push((async () => {
      const today = [`select public.my_day($1)->>'day' as value`, [space], DAY];
      await call('today', n, clock, ...today);
      if (stopped) return;
      await call('tick', n, clock, `select public.set_task_done($1, $2, true, gen_random_uuid(), null)->>'done' as value`, [task, DAY], '1');  // one done today
      if (stopped) return;
      await call('today', n, clock, ...today);
    })());
  }
  await Promise.all(visits);
  over = true;
  await watch;
  stopped = stopped || await guard().catch(() => 'the guard could not read the database');

  const { rows: [kept] } = await pool.query(`select count(*)::integer as ticks, count(distinct owner_id)::integer as people
    from public.task_days where space_id = $1 and day = $2 and done`, [space, DAY]);
  const done = calls.filter((c) => c.op === 'tick' && !c.code).length;
  const failures = {};
  for (const c of calls) if (c.code) failures[`${c.op} ${c.code}`] = (failures[`${c.op} ${c.code}`] || 0) + 1;
  const problems = stopped ? [`stopped itself: ${stopped}`] : [];
  for (const op of ['today', 'tick']) {
    const mine = calls.filter((c) => c.op === op);
    const all = p95(mine.map((c) => c.ms));
    const windows = [0, 1, 2, 3, 4, 5].map((w) => p95(mine.filter((c) => Math.min(5, Math.floor((6 * (c.at - began)) / length)) === w).map((c) => c.ms)));
    console.log(`${op}: ${mine.length} calls, 95th percentile ${all} ms (limit ${LIMITS.pass}), slowest ${mine.reduce((max, c) => Math.max(max, c.ms), 0)} ms; by sixth of the time: ${windows.join(', ')}`);
    if (all >= LIMITS.pass) problems.push(`${op} is over ${LIMITS.pass} ms`);
  }
  console.log(`failed calls: ${JSON.stringify(failures)}; database at most ${Math.max(0, ...size)} MB, ${Math.max(0, ...used)} connections`);
  if (Object.keys(failures).length) problems.push('some calls failed');
  // A tick that timed out here may still have been saved, so only a missing or doubled one is wrong.
  if (kept.ticks !== kept.people || kept.ticks < done) problems.push('the ticks saved do not match the ticks answered');
  if (!stopped && calls.length !== members * 3) problems.push('not every call was made');
  console.log(problems.length ? `LOAD-STAGING traffic: FAILED: ${problems.join('; ')}` : 'LOAD-STAGING traffic: passed');
  if (problems.length) process.exitCode = 1;
}

main().catch((error) => { console.error('LOAD-STAGING traffic: could not run:', error.code || error.message); process.exitCode = 1; })
  .finally(() => pool.end());
