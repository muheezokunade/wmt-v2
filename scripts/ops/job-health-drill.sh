#!/usr/bin/env bash
# F-07 (#260), part 3, on a LOCAL Supabase stack only: a forced close failure must turn the health
# check red, and a healthy database must keep it green. Needs SUPABASE_URL, SUPABASE_SERVICE_KEY and
# DB_URL from `supabase status` (local demo keys). Refuses anything that isn't 127.0.0.1 or localhost.
set -euo pipefail
for u in "$SUPABASE_URL" "$DB_URL"; do
  case "$u" in *127.0.0.1*|*localhost*) ;; *) echo "Local stack only: $u"; exit 1 ;; esac
done
q() { psql "$DB_URL" -X -qAt -v ON_ERROR_STOP=1 -c "$1"; }
export IGNORE_JOBS='notify_sender,payments_*'   # as on staging, where the Workers have no cron (A-03)
pass=0; fail=0
expect() { # expect <name> <wanted exit> <grep pattern or ''>
  local name=$1 want=$2 pattern=$3 out code
  set +e; out=$(node scripts/ops/job-health.mjs 2>&1); code=$?; set -e
  printf '%s\n' "$out" | sed 's/^/#   /'
  if [ "$code" = "$want" ] && { [ -z "$pattern" ] || grep -q -- "$pattern" <<< "$out"; }; then
    echo "ok - $name"; pass=$((pass + 1))
  else
    echo "not ok - $name (exit $code, wanted $want)"; fail=$((fail + 1))
  fi
}

echo '# 1. Every scheduled job has just run and succeeded'
q "insert into private.job_runs (job, started_at, finished_at, ok) select job, now(), now(), true from private.job_expectations"
expect 'F-07: a healthy database keeps the health check green' 0 'Every scheduled job is on time'

echo '# 2. The close is forced to fail, and pg_cron runs it twice through run_job'
q "create or replace function private.close_due_days(p_max_days integer default 60) returns integer
   language plpgsql security definer set search_path = '' as \$\$ begin raise exception 'F-07 forced close failure'; end \$\$"
q "select private.run_job('wmt-close-due-days')"
q "select private.run_job('wmt-close-due-days')"
expect 'F-07: a forced close failure turns the health check red, naming the job' 1 'job wmt-close-due-days: failing'

echo '# 3. The database does not answer'
SUPABASE_URL=http://127.0.0.1:9 expect 'F-07: no answer from the database turns the health check red' 1 'no answer'

echo "1..$((pass + fail))"
echo "# $pass passed, $fail failed"
[ "$fail" = 0 ]
