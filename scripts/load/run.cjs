// Runs only against a fresh Supabase CLI database on this runner.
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
const pool = new Pool({ host: '127.0.0.1', port: 54322, user: 'postgres', database: 'postgres',
  max: 24, ssl: false, statement_timeout: 900000 });
const space = "md5('launch')::uuid";
const sql = {
  today: "select public.my_day(" + space + ")->>'day' as value",
  tick: "select public.set_task_done(md5('task-'||$1::text)::uuid,'2027-03-10',true,gen_random_uuid(),null)->>'done' as value",
  bail: 'select public.bail_out_miss_item($1) as value',
};
const clock = { today: '22:30', tick: '22:59', locked: '23:00', bail: '23:15', after: '23:30' };
const items = new Map();
let errors = 0;
async function transaction(time, work) {
  const db = await pool.connect();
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
    return await transaction(clock[op], async db => {
      await db.query(`select set_config('request.jwt.claims',json_build_object(
        'sub',md5('member-'||$1::text)::uuid,'role','authenticated')::text,true)`, [id]);
      await db.query('set local role authenticated');
      const tick = op === 'tick' || op === 'locked';
      const result = tick ? await db.query(sql.tick, [id]) : op === 'bail'
        ? await db.query(sql.bail, [items.get(id)]) : await db.query(sql.today);
      assert.equal(result.rows[0].value, tick ? '1' : op === 'bail' ? 100 : '2027-03-10');
      return op === 'bail' ? 'charged' : op;
    });
  } catch (e) {
    if (e.code === 'P0001' && ((op === 'locked' && e.message === 'day_locked') ||
      (op === 'bail' && e.message === 'not_open'))) return e.message;
    throw e;
  }
}

const server = createServer(async (req, res) => {
  const match = /^\/(today|tick|locked|bail|after)\/([1-9]\d{0,2}|1000)$/.exec(req.url);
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
      stdio: 'inherit', env: { PATH: process.env.PATH, PHASE: phase, NO_PROXY: '127.0.0.1' },
    });
    proc.on('error', reject);
    proc.on('exit', code => code === 0 ? resolve() : reject(new Error('Failed launch phase: ' + phase)));
  });
}

async function drain(name, limit) {
  const seen = new Set();
  for (let batch = 1; batch <= 100; batch++) {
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
  await run('before');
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
  await Promise.all([run('lock'), closing(), drain('renewals', 20), drain('notifications', 200)]);
  const elapsed = Date.now() - start;
  const { rows } = await pool.query(`select count(*)::int as closed,
    count(*) filter(where status='perfect')::int as perfect,
    count(*) filter(where status='missed')::int as missed
    from public.day_results where space_id=${space} and day='2027-03-10'`);
  console.log('23:00 closure + lock and queue checks (ms)', elapsed, rows[0]);
  assert.deepEqual(rows[0], { closed: 1000, perfect: 900, missed: 100 });
  assert.ok(elapsed < 900000);
  const missed = await pool.query(`select id, n from public.miss_items
    join generate_series(10,1000,10) n on owner_id=md5('member-'||n)::uuid
    where space_id=${space} and kind='reflection_note' and status='open'`);
  for (const { id, n } of missed.rows) items.set(n, id);
  assert.equal(items.size, 100);
  await run('after');
  const proof = await pool.query(`select
    (select count(distinct user_id)::int from public.notifications where dedupe_key='launch' and push_status='sending') as claimed,
    (select count(distinct user_id)::int from public.payments where status='pending') as pending,
    (select count(*)::int from public.coin_ledger where key like 'bail:%' and amount=-100) as debits,
    (select count(distinct user_id)::int from public.coin_ledger where key like 'bail:%') as charged`);
  console.log('23:30 invariants', proof.rows[0]);
  assert.deepEqual(proof.rows[0], { claimed: 1000, pending: 1000, debits: 100, charged: 100 });
  assert.equal(errors, 0);
}

main().catch(e => { console.error(e.message, e.code, e.position); process.exitCode = 1; })
  .finally(async () => { server.close(); await pool.end(); });
