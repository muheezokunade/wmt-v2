// F-07 (#260), part 3: the outside check on every scheduled job and the coin and XP ledger. A GitHub
// Action runs this every 10 minutes (.github/workflows/job-health.yml). It asks the database two
// questions with the service key, read_job_health() and read_ledger_integrity(), and fails when any
// job is late, missing or failing, when the ledger is off, or when it can't get an answer at all
// (fails closed: a database that doesn't answer is an alert too). A failed run is the alert: GitHub
// marks it red, and AP-06 (#280) turns a failed scheduled run into one deduplicated issue.
// It prints job names and counts only: no member, no error text.
//
// Usage: SUPABASE_URL=... SUPABASE_SERVICE_KEY=... [IGNORE_JOBS=notify_sender,payments_*] node scripts/ops/job-health.mjs
import { appendFileSync } from 'node:fs';

const PRODUCTION_REF = 'hnrqxljywcecfucvtyrh';
const LEDGER_COUNTS = ['missing_stats', 'coin_mismatches', 'xp_mismatches', 'negative_stats', 'negative_coin_ledger', 'coin_without_ledger', 'xp_without_ledger'];

/** "notify_sender,payments_*" -> a test for job names. */
export function ignoreTest(list = '') {
  const parts = list.split(',').map((s) => s.trim()).filter(Boolean);
  return (job) => parts.some((p) => (p.endsWith('*') ? job.startsWith(p.slice(0, -1)) : job === p));
}

/**
 * The verdict from the two answers. `jobs` is read_job_health()'s rows ({ job, state }), `ledger` is
 * read_ledger_integrity()'s object; either may be an Error when the call failed.
 */
export function assess({ jobs, ledger, ignore = () => false }) {
  const problems = [];
  if (jobs instanceof Error || !Array.isArray(jobs)) problems.push(`job health: no answer (${jobs instanceof Error ? jobs.message : 'not a list'})`);
  else for (const row of jobs) if (!ignore(row.job)) problems.push(`job ${row.job}: ${row.state}`);
  if (ledger instanceof Error || !ledger || typeof ledger !== 'object') problems.push(`ledger: no answer (${ledger instanceof Error ? ledger.message : 'not an object'})`);
  else if (ledger.ok !== true) {
    const off = LEDGER_COUNTS.filter((k) => Number(ledger[k]) > 0).map((k) => `${k} ${ledger[k]}`);
    problems.push(`ledger: off (${off.join(', ') || 'ok is not true'})`);
  }
  const ignored = Array.isArray(jobs) ? jobs.filter((r) => ignore(r.job)).map((r) => `${r.job} (${r.state})`) : [];
  return { ok: problems.length === 0, problems, ignored };
}

async function rpc(url, key, name) {
  const headers = key.startsWith('sb_') ? { apikey: key } : { apikey: key, Authorization: `Bearer ${key}` };
  const res = await fetch(`${url}/rest/v1/rpc/${name}`, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: '{}', signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
  return res.json();
}

export async function main(env = process.env) {
  const { SUPABASE_URL: url = '', SUPABASE_SERVICE_KEY: key = '', IGNORE_JOBS = '', GITHUB_STEP_SUMMARY } = env;
  if (!url || !key) throw new Error('SUPABASE_URL and SUPABASE_SERVICE_KEY are needed');
  if (url.includes(PRODUCTION_REF) && env.ALLOW_PRODUCTION !== 'true') throw new Error('Production needs ALLOW_PRODUCTION=true (a go-live step)');
  const [jobs, ledger] = await Promise.all([
    rpc(url, key, 'read_job_health').catch((e) => e),
    rpc(url, key, 'read_ledger_integrity').catch((e) => e),
  ]);
  const verdict = assess({ jobs, ledger, ignore: ignoreTest(IGNORE_JOBS) });
  const lines = verdict.ok ? ['Every scheduled job is on time, and the ledger matches.'] : verdict.problems.map((p) => `- ${p}`);
  if (verdict.ignored.length) lines.push(`Not checked here: ${verdict.ignored.join(', ')}`);
  console.log(lines.join('\n'));
  if (GITHUB_STEP_SUMMARY) appendFileSync(GITHUB_STEP_SUMMARY, `### Job health: ${verdict.ok ? 'ok' : 'ALERT'}\n\n${lines.join('\n')}\n`);
  if (!verdict.ok) for (const p of verdict.problems) console.log(`::error::${p}`);
  return verdict.ok ? 0 : 1;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().then((code) => { process.exitCode = code; }, (error) => { console.log(`::error::${error.message}`); process.exitCode = 1; });
}
