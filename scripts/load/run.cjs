// Runs only against a fresh Supabase CLI database on this runner.
const { setTimeout: sleep } = require('node:timers/promises');
const { Pool } = require('pg');
const { createServer } = require('node:http');
const { execFileSync, spawn } = require('node:child_process');
const { readFileSync } = require('node:fs');
const assert = require('node:assert/strict');

process.chdir(__dirname);
assert.equal(process.env.RUNNER_ENVIRONMENT, 'github-hosted', 'Use a disposable GitHub-hosted runner');
const container = 'supabase_db_wmt-v2';
const port = execFileSync('docker', ['port', container, '5432/tcp'], { encoding: 'utf8' });
assert.match(port, /:54322$/m);
// LOAD_POOL sets the database connections (24 by default; Micro's Supavisor transaction pool is 15).
// SPREAD_MINUTES > 0 spreads the 22:30–22:59 arrivals over that many real minutes (L-02 phase 2).
const poolSize = Number(process.env.LOAD_POOL || 24);
const spreadMinutes = Number(process.env.SPREAD_MINUTES || 0);
assert.ok(Number.isInteger(poolSize) && poolSize >= 4 && poolSize <= 60, 'LOAD_POOL between 4 and 60');
assert.ok(Number.isInteger(spreadMinutes) && spreadMinutes >= 0 && spreadMinutes <= 45, 'SPREAD_MINUTES between 0 and 45');
const arrivals = process.env.ARRIVALS === 'even' ? 'even' : 'rush';
const pool = new Pool({ host: '127.0.0.1', port: 54322, user: 'postgres', database: 'postgres',
  max: poolSize, ssl: false, statement_timeout: 900000 });
const space = "md5('launch')::uuid";
const sql = {
  today: "select public.my_day(" + space + ")->>'day' as value",
  tick: `select public.set_task_done(md5($1::text||':task:2027-03-01:'||$2::text)::uuid,
    '2027-03-10',true,gen_random_uuid(),$3::timestamptz)->>'done' as value`,
  bail: 'select public.bail_out_miss_item($1) as value',
};
const clock = { today: '22:30', tick: '22:59', locked: '23:00', sync: '23:00', donation: '23:15', reflection_note: '23:15', after: '23:30' };
const items = new Map();
let errors = 0;
let syncing = 0;
const contestedMember = 901;
const contenders = new Map();
const timings = { today: [], tick: [] };
async function overlap(started) {
  const expires = Date.now() + 30000;
  while (!(await started())) {
    if (Date.now() > expires) throw new Error('Race did not start');
    await sleep(20);
  }
  // Allow concurrent transactions to reach the contested row before releasing it.
  await sleep(500);
}
async function transaction(time, work, timing) {
  const start = performance.now();
  const db = await pool.connect();
  if (timing) timing.wait = performance.now() - start;
  try {
    await db.query('begin');
    await db.query("select set_config('wmt.test_now',$1,true)", ['2027-03-10 ' + time + '+01']);
    const result = await work(db);
    await db.query('commit');
    return result;
  } catch (e) {
    await db.query('rollback');
    throw e;
  } finally {
    db.release();
  }
}

async function member(op, id) {
  try {
    const timing = { at: Date.now(), start: performance.now() };
    const outcome = await transaction(clock[op], async db => {
      await db.query(`select set_config('request.jwt.claims',json_build_object(
        'sub',md5('member-'||$1::text)::uuid,'role','authenticated')::text,true)`, [id]);
      await db.query('set local role authenticated');
      const start = performance.now();
      if (op === 'reflection_note' || op === 'donation') {
        if (id === contestedMember) contenders.set(op, db.processID);
        const result = await db.query(sql.bail, [items.get(id + ':' + op)]);
        assert.equal(result.rows[0].value, op === 'reflection_note' ? 100 : 50);
        return 'charged';
      }
      if (op === 'today' || op === 'after') {
        const result = await db.query(sql.today);
        assert.equal(result.rows[0].value, '2027-03-10');
      } else {
        if (op === 'sync') syncing++;
        const slot = op === 'sync' ? 8 : id <= 200 ? 7 : id <= 900 ? 10 : 6;
        const result = await db.query(sql.tick, [id, slot, op === 'sync' ? '2027-03-10 22:59:59+01' : null]);
        assert.equal(Number(result.rows[0].value), slot);
      }
      timing.rpc = performance.now() - start;
      return op;
    }, timing);
    timing.total = performance.now() - timing.start;
    timings[op]?.push(timing);
    return outcome;
  } catch (e) {
    if (e.code === 'P0001' && ((op === 'locked' && e.message === 'day_locked') ||
      ((op === 'donation' || op === 'reflection_note') && e.message === 'not_enough_coins'))) return e.message;
    throw e;
  }
}

const server = createServer(async (req, res) => {
  const match = /^\/(today|tick|sync|locked|reflection_note|donation|after)\/([1-9]\d{0,2}|1000)$/.exec(req.url);
  if (!match || req.method !== 'POST') return res.writeHead(404).end();
  try {
    res.end(await member(match[1], Number(match[2])));
  } catch (e) {
    if (++errors <= 3) console.error('Unexpected database outcome', match[1], e.code, e.message);
    res.writeHead(500).end();
  }
});

function run(phase) {
  return new Promise((resolve, reject) => {
    const proc = spawn('k6', ['run', '--quiet', '--no-usage-report', 'launch.js'], {
      stdio: 'inherit',
      env: { PATH: process.env.PATH, PHASE: phase, NO_PROXY: '127.0.0.1', SPREAD_MINUTES: String(spreadMinutes), ARRIVALS: arrivals },
    });
    proc.on('error', reject);
    proc.on('exit', code => code === 0 ? resolve() : reject(new Error('Failed launch phase: ' + phase)));
  });
}

async function drain(name, limit) {
  const seen = new Set();
  for (let batch = 1; batch <= 300; batch++) {
    const result = await transaction('23:00', db => db.query(
      'select ' + (name === 'notifications' ? 'user_id' : 'subscription_id') +
      ' as id from public.claim_' + name + '($1)', [limit]));
    if (!result.rowCount) {
      console.log(name, 'batches', batch - 1);
      break;
    }
    assert.ok(result.rowCount <= limit);
    for (const { id } of result.rows) {
      if (name === 'notifications') continue; // Closing a day can queue other notices too.
      assert.ok(!seen.has(id), 'duplicate renewal');
      seen.add(id);
    }
    if (batch === 1) console.log(name, 'first batch', result.rowCount);
  }
  if (name === 'renewals') assert.equal(seen.size, 1000);
}

async function main() {
  await transaction('22:30', db => db.query(readFileSync('seed.sql', 'utf8')));
  await new Promise(resolve => server.listen(18080, '127.0.0.1', 1024, resolve));
  const history = await pool.query(`select count(*)::int as days from public.day_results
    where space_id=${space} and day<'2027-03-10'`);
  assert.equal(history.rows[0].days, 90000);
  console.log('database connections', poolSize, spreadMinutes ? 'arrivals ' + arrivals + ' over ' + spreadMinutes + ' min' : 'arrivals all at once');
  const opened = Date.now();
  await run(spreadMinutes ? 'spread' : 'before');
  const quantile = (values, q) => values.sort((a, b) => a - b)[Math.ceil(q * values.length) - 1];
  for (const [op, samples] of Object.entries(timings)) {
    assert.equal(samples.length, 1000);
    const p95 = key => quantile(samples.map(x => x[key]), 0.95).toFixed(1);
    console.log(op, 'p95 pool wait ms', p95('wait'), 'RPC round trip ms', p95('rpc'), 'adapter total ms', p95('total'));
  }
  if (spreadMinutes) {
    // Busiest windows first: the p95 a member saw in each five-minute slice of the half hour.
    const width = Math.max(1, Math.round(spreadMinutes / 6)) * 60000;
    for (const op of ['today', 'tick']) {
      const windows = new Map();
      for (const t of timings[op]) {
        const w = Math.floor((t.at - opened) / width);
        windows.set(w, [...(windows.get(w) || []), t.total]);
      }
      const line = [...windows].sort((a, b) => a[0] - b[0])
        .map(([w, v]) => `${w * width / 60000}-${(w + 1) * width / 60000} min: ${v.length} members, p95 ${quantile(v, 0.95).toFixed(0)} ms`);
      console.log(op, 'by window |', line.join(' | '));
    }
  }
  const start = Date.now();
  const close = () => transaction('23:00', db => db.query('select private.close_due_days()'));
  const closing = async () => {
    for (let n = 0; n < 20; n++) {
      await close();
      const { rows } = await pool.query(`select count(*)::int as total from public.day_results
        where space_id=${space} and day='2027-03-10'`);
      if (rows[0].total === 1000) {
        console.log('23:00 day close ms', Date.now() - start, 'calls', n + 1);
        await close(); // Replaying the scheduler must not duplicate a result.
        return;
      }
    }
    throw new Error('Closer did not finish the cohort');
  };
  // Hold the first close uncommitted while devices upload their pre-lock taps.
  // Release after a bounded overlap even when the corrected RPC waits on a lock.
  let devices;
  await transaction('23:00', async db => {
    await db.query('select private.close_due_days()');
    devices = run('lock');
    await overlap(() => syncing > 0);
    console.log('23:00 offline calls started before commit', syncing);
  });
  await Promise.all([devices, closing(), drain('renewals', 20), drain('notifications', 15)]);
  const elapsed = Date.now() - start;
  const { rows } = await pool.query(`select count(*)::int as closed,
    count(*) filter(where status='met' and tasks_done=8)::int as met,
    count(*) filter(where status='perfect')::int as perfect,
    count(*) filter(where status='missed')::int as missed
    from public.day_results where space_id=${space} and day='2027-03-10'`);
  console.log('23:00 closure + lock and queue checks (ms)', elapsed, rows[0]);

  assert.ok(elapsed < 900000);
  const missed = await pool.query(`select id, n, kind from public.miss_items
    join generate_series(901,1000) n on owner_id=md5('member-'||n)::uuid
    where space_id=${space} and kind in ('reflection_note','donation') and status='open'`);
  for (const { id, n, kind } of missed.rows) items.set(n + ':' + kind, id);
  assert.equal(items.size, 200);
  // Holding all 100 balances can block all 23 other pool clients on different
  // members. Hold only one row so both contenders can always obtain a client.
  await transaction('23:15', async db => {
    const balances = await db.query(`select coins from public.member_stats where space_id=${space}
      and user_id in (select md5('member-'||n)::uuid from generate_series(901,1000) n)`);
    assert.equal(balances.rowCount, 100);
    assert.ok(balances.rows.every(row => row.coins === 120));
    const held = await db.query(`select coins from public.member_stats where space_id=${space}
      and user_id=md5('member-'||$1::text)::uuid for update`, [contestedMember]);
    assert.equal(held.rowCount, 1);
    devices = run('after');
    await overlap(async () => {
      if (contenders.size !== 2) return false;
      // The second waiter may queue behind the first tuple lock. Both must
      // be blocked by this transaction or the other contender in the pair.
      const { rows } = await db.query(`select count(*)::int as waiting from unnest($1::int[]) as p(pid)
        where pg_blocking_pids(pid) && array_append($1::int[], pg_backend_pid())`, [[...contenders.values()]]);
      return rows[0].waiting === 2;
    });
    console.log('23:15 confirmed two blocked bail-out requests on one balance');
  });
  await devices;
  const proof = await pool.query(`select
    (select count(distinct user_id)::int from public.notifications where dedupe_key='launch' and push_status='sending') as claimed,
    (select count(distinct user_id)::int from public.payments where status='pending') as pending,
    (select count(*)::int from public.coin_ledger where key like 'bail:%' and amount in (-100,-50)) as debits,
    (select count(distinct user_id)::int from public.coin_ledger where key like 'bail:%') as charged,
    (select count(*)::int from public.member_stats where space_id=${space} and coins<0) as negative,
    (select count(*)::int from public.task_days where space_id=${space} and day='2027-03-10'
     and done and ticked_at='2027-03-10 22:59:59+01') as synced`);
  console.log('23:30 invariants', proof.rows[0]);
  console.log('A-01 stale outcomes', 200 - rows[0].met, 'F-04 overdrawn balances', proof.rows[0].negative);
  assert.deepEqual({ ...rows[0], ...proof.rows[0] }, {
    closed: 1000, perfect: 700, met: 200, missed: 100, claimed: 1000, pending: 1000,
    debits: 100, charged: 100, negative: 0, synced: 200,
  });
  assert.equal(errors, 0);
}

main().catch(e => { console.error(e.message, e.code, e.position); process.exitCode = 1; })
  .finally(async () => { server.close(); await pool.end(); });
