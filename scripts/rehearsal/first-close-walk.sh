#!/usr/bin/env bash
# FRIDAY-CLOSE (Reviewer, #830 29 Dec 20:45): the first close of the prayers apart, walked on the rehearsal's copy.
#
#   scripts/rehearsal/first-close-walk.sh <folder holding prayers-apart-date.sql and prayers-apart-eve.sql>
#
# Run by update-rehearsal.sh with REHEARSAL_WALK=first-close, after the updates are on the copy (APP_URL, the app's own
# role, as the jobs run; DB_URL, the admin role, for the guard below). On the copy only:
#
#   0. Proves nothing can leave the copy, or stops: no extension that calls out (http, dblink, postgres_fdw, wrappers) is
#      installed; pg_net, if there, gets a guard that refuses every request, and its queue is checked again at the end;
#      no function of the app's own calls out. Mail can't go either: nothing in the database sends it, and the throwaway
#      Supabase's own mail goes to its own inbox. Scheduled jobs stay switched off; this script runs them itself.
#   1. prayers-apart-date.sql at Thursday 31 December 12:00 Lagos (skipped if the copy already has 1 January set).
#   2. The made-up clock (wmt.test_now) from Thursday 31 December 12:00 to Saturday 2 January 07:00 Lagos in 5-minute
#      steps. At each step, every scheduled job whose schedule fell due since the last one runs once, in its own
#      transaction, in the order the jobs were made. prayers-apart-eve.sql runs at 19:00 Lagos on Thursday.
#   3. First, everything ticked at 9pm on any day from 28 to 30 December that is still open on the copy (it is taken on
#      Wednesday afternoon; left alone, Wednesday would close as missed and block Friday's ticks). Then, made-up ticks
#      from a fixed seed (WALK_SEED): on Thursday and Friday, each active member at noon in their own time
#      zone ticks, through the app's own call (set_task_done, as the member), one of: everything; every action of their
#      own and four of the five prayers; the five prayers and two thirds of their own actions; the prayers only; nothing.
#   4. first-close-checks.sql: nine yes/no answers.
#
# Prints only: each job, ok or its error codes, and its slowest run; the slowest step; the nine answers. No count of
# members, no name, no id. Everything else (the date and evening scripts' own lines, refused ticks, what's behind a "no")
# is encrypted to the Reviewer's certificate (ops/oneoff-recipient.pem), as the private one-offs are, and printed as
# ciphertext. Exits 1 if any answer is "no", the made-up days didn't all reach Friday's close, any job failed, or a step of
# its own failed.
#
# WALK_FROM, WALK_TO and WALK_STEP_MINUTES change the clock (first-close-walk.test.sh shortens nothing: it walks the
# whole way, so the time it prints is the real one).
set -uo pipefail
oneoff="$(cd "${1:?usage: first-close-walk.sh <oneoff-folder>}" && pwd)"
repo="$(cd "$(dirname "$0")/../.." && pwd)"
: "${APP_URL:?}" "${DB_URL:?}"
seed="${WALK_SEED:-first-close-2026-12-31}"
from="${WALK_FROM:-2026-12-31T11:00:00+00:00}"   # Thursday 12:00 Lagos
to="${WALK_TO:-2027-01-02T06:00:00+00:00}"       # Saturday 07:00 Lagos
eve_at="${WALK_EVE_AT:-2026-12-31T18:00:00+00:00}" # Thursday 19:00 Lagos
step="${WALK_STEP_MINUTES:-5}"
recipient="${PRIVATE_LOG_RECIPIENT:-$repo/ops/oneoff-recipient.pem}"
umask 077
w="$(mktemp -d)"
trap 'rm -rf "$w"' EXIT
: > "$w/private.txt"
red=0
began=$(date +%s)

stop() { echo "**The walk stopped: $1.**"; red=1; finish; }
code_of() { grep -Eo '(ERROR|FATAL): +[0-9A-Z]{5}' "$1" 2>/dev/null | grep -Eo '[0-9A-Z]{5}$' | sort -u | paste -sd, - || true; }
# The encrypted part, then the exit code. Called once, at the end or on a stop.
finish() {
  # Local tests only (first-close-walk.test.sh): a plain copy of the details on this machine. Never set on a runner.
  [ -z "${WALK_DETAILS_COPY:-}" ] || cp "$w/private.txt" "$WALK_DETAILS_COPY"
  echo
  if [ -s "$w/private.txt" ] && [ -s "$recipient" ]; then
    echo '<details><summary>Details, encrypted to the Reviewer (ids and days behind any "no", refused ticks, the scripts'"'"' own lines)</summary>'
    echo
    echo '```'
    openssl cms -encrypt -binary -aes256 -outform PEM -in "$w/private.txt" "$recipient" 2>/dev/null || echo '(the encryption failed: nothing shown)'
    echo '```'
    echo '</details>'
  fi
  echo
  echo "Walk took $(( $(date +%s) - began )) s."
  exit "$red"
}
q() { psql "$APP_URL" -XAtq -v ON_ERROR_STOP=1 "$@"; }

echo
echo "**FRIDAY-CLOSE, on the copy:** the clock from $from to $to (UTC) in $step-minute steps, every job when due."
echo

# 0. Nothing leaves the copy.
outside=$(psql "$DB_URL" -XAt -c "select string_agg(extname, ',' order by extname) from pg_extension
                                   where extname in ('http', 'dblink', 'postgres_fdw', 'wrappers', 'pgsql-http')" 2>/dev/null) ||
  stop 'could not read the extensions'
[ -z "$outside" ] || stop "an extension that can call outside is installed ($outside)"
# A function of the app's own that calls out (pg_net, http, dblink, a program, a file): there must be none.
callers=$(psql "$DB_URL" -XAt -c "
  select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname in ('public', 'private', 'session_guard', 'migration') and p.prokind in ('f', 'p')
     and pg_get_functiondef(p.oid) ~* '(\mnet\.http_|\mhttp_(get|post|put|patch|delete|request)\M|\mdblink|\mto\s+program\M|\mpg_read_file|\mlo_export)'" 2>/dev/null) ||
  stop 'could not read the functions'
[ "$callers" = 0 ] || stop "a function of the app's own can call outside ($callers)"
has_net=$(psql "$DB_URL" -XAt -c "select count(*) from pg_extension where extname = 'pg_net'" 2>/dev/null) || stop 'could not read pg_net'
net_before=0
if [ "$has_net" = 1 ]; then
  psql "$DB_URL" -Xq -v ON_ERROR_STOP=1 -c "
    create schema if not exists walk_guard;
    create or replace function walk_guard.refuse_outside() returns trigger language plpgsql as \$g\$
      begin raise exception 'first-close walk: no outside calls from the copy' using errcode = 'WALK1'; end \$g\$;
    drop trigger if exists walk_refuse_outside on net.http_request_queue;
    create trigger walk_refuse_outside before insert on net.http_request_queue for each row execute function walk_guard.refuse_outside();" \
    >/dev/null 2>"$w/step.log" || stop "could not guard pg_net ($(code_of "$w/step.log"))"
  net_before=$(psql "$DB_URL" -XAt -c "select (select count(*) from net.http_request_queue) + (select count(*) from net._http_response)") ||
    stop 'could not read pg_net'
  echo '- Nothing can leave the copy: no extension that calls outside, no function of the app'"'"'s own that does, and pg_net refuses every request.'
else
  echo '- Nothing can leave the copy: no extension that calls outside (pg_net isn'"'"'t installed either), and no function of the app'"'"'s own that does.'
fi
cron_off=$(psql "$DB_URL" -XAt -c "select coalesce(current_setting('cron.launch_active_jobs', true), 'off')" 2>/dev/null || echo '?')
[ "$cron_off" = off ] || stop 'the scheduled jobs are not switched off on the copy'

# The notices already there, so the checks look only at the walk's own.
psql "$DB_URL" -Xq -v ON_ERROR_STOP=1 -c "create schema if not exists walk_guard;
  grant usage on schema walk_guard to postgres;
  create table walk_guard.notes_before as select id from public.notifications;
  grant select on walk_guard.notes_before to postgres;" >/dev/null 2>"$w/step.log" ||
  stop "could not note the notices already there ($(code_of "$w/step.log"))"

# 1. The start date, as the Reviewer sets it on Thursday.
set_already=$(q -c "select coalesce((select ss.prayers_apart_from = date '2027-01-01' from public.space_settings ss
                                     join public.spaces s on s.id = ss.space_id where s.slug = 'wmt'), false)" 2>/dev/null) ||
  stop 'could not read WMT'"'"'s settings'
if [ "$set_already" = t ]; then
  echo '- prayers-apart-date.sql: not run, the copy already has 1 January set.'
else
  PGOPTIONS="-c wmt.test_now=$from" psql "$APP_URL" -Xq -v VERBOSITY=sqlstate -f "$oneoff/prayers-apart-date.sql" >>"$w/private.txt" 2>"$w/date.log"
  st=$?; cat "$w/date.log" >> "$w/private.txt"
  [ "$st" = 0 ] || stop "prayers-apart-date.sql refused ($(code_of "$w/date.log"))"
  echo '- prayers-apart-date.sql: ran at Thursday 12:00 Lagos.'
fi

# 2 and 3. The jobs and their schedules, the plan, and the walk in two sessions (the evening script runs between them).
psql "$APP_URL" -XAt -F $'\t' -v ON_ERROR_STOP=1 -c "select jobid, jobname, schedule from cron.job where active order by jobid" \
  > "$w/jobs.tsv" 2>/dev/null || stop 'could not read the scheduled jobs'
psql "$APP_URL" -XAt -F $'\t' -v ON_ERROR_STOP=1 -c "select jobid, command from cron.job where active order by jobid" \
  > "$w/commands.tsv" 2>/dev/null || stop 'could not read the scheduled jobs'
cron_tz=$(psql "$APP_URL" -XAt -c "select coalesce(current_setting('cron.timezone', true), 'GMT')" 2>/dev/null || echo GMT)
python3 "$repo/scripts/rehearsal/first-close-plan.py" "$w/jobs.tsv" "$from" "$to" "$step" "$cron_tz" > "$w/plan.tsv" 2>"$w/plan.log" ||
  stop "$(cat "$w/plan.log")"
while IFS=$'\t' read -r id command; do printf '%s\n' "$command" > "$w/job-$id.sql"; done < "$w/commands.tsv"
cut -f1,2 "$w/jobs.tsv" > "$w/names.tsv"

cat > "$w/setup.sql" <<'SQL'
\set ON_ERROR_STOP off
\set VERBOSITY sqlstate
set client_min_messages = error;
-- The seed decides each member's day: 0 everything, 1 own actions and four prayers, 2 prayers and two thirds of own,
-- 3 prayers only, 4 nothing. The same seed gives the same days on every run.
create function pg_temp.pick(p_user uuid, p_day date, p_salt text default '') returns integer language sql stable as $$
  select (('x' || substr(md5(current_setting('walk.seed') || ':' || p_user || ':' || p_day || p_salt), 1, 7))::bit(28)::integer % 5) $$;
create temp table if not exists walk_ticked (user_id uuid, day date, pattern integer, primary key (user_id, day));
create temp table if not exists walk_refused (user_id uuid, day date, code text, why text);
create function pg_temp.walk_ticks(p_after timestamptz, p_upto timestamptz) returns void language plpgsql as $$
declare
  m record; t record; d date; v_noon timestamptz; v_pat integer; v_skip text; v_own integer; v_keep integer; v_i integer;
  v_at timestamptz;
begin
  for m in select ms.space_id, ms.user_id, private.member_time_zone(ms.space_id, ms.user_id) as tz
             from public.memberships ms join public.spaces s on s.id = ms.space_id and s.slug = 'wmt' where ms.status = 'active' loop
    foreach d in array array[date '2026-12-28', date '2026-12-29', date '2026-12-30', date '2026-12-31', date '2027-01-01'] loop
      v_noon := (d + time '12:00') at time zone m.tz;
      continue when v_noon > p_upto or (p_after is not null and v_noon <= p_after)
                 or exists (select 1 from walk_ticked w where w.user_id = m.user_id and w.day = d);
      v_pat := pg_temp.pick(m.user_id, d);
      v_at := p_upto;
      if d < date '2026-12-31' then   -- open since before the walk: a full day, ticked that evening
        continue when p_after is not null or exists (select 1 from public.day_results r where r.space_id = m.space_id and r.user_id = m.user_id and r.day = d);
        v_pat := 0;
        v_at := (d + time '21:00') at time zone m.tz;
      end if;
      perform set_config('wmt.test_now', v_at::text, true);
      v_skip := (array['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'])[1 + pg_temp.pick(m.user_id, d, ':prayer')];
      insert into walk_ticked values (m.user_id, d, v_pat);
      select count(*) filter (where x.builtin is null or x.builtin not in ('fajr', 'dhuhr', 'asr', 'maghrib', 'isha')) into v_own
        from private.tasks_on(m.space_id, m.user_id, d) x;
      v_keep := v_own - ceil(v_own / 3.0)::integer;   -- two of three
      v_i := 0;
      for t in select x.id, coalesce(x.builtin in ('fajr', 'dhuhr', 'asr', 'maghrib', 'isha'), false) as prayer, x.builtin
                 from private.tasks_on(m.space_id, m.user_id, d) x order by x.id loop
        if not t.prayer then v_i := v_i + 1; end if;
        continue when v_pat = 4
                   or (v_pat = 1 and t.prayer and t.builtin = v_skip)
                   or (v_pat = 2 and not t.prayer and v_i > v_keep)
                   or (v_pat = 3 and not t.prayer);
        begin
          perform set_config('request.jwt.claims', json_build_object('sub', m.user_id, 'role', 'authenticated')::text, true);
          execute 'set local role authenticated';
          perform public.set_task_done(t.id, d, true, gen_random_uuid(), private.rules_now());
          execute 'reset role';
        exception when others then
          execute 'reset role';
          insert into walk_refused values (m.user_id, d, sqlstate, left(sqlerrm, 60));
        end;
      end loop;
    end loop;
  end loop;
  perform set_config('request.jwt.claims', '', true);
  perform set_config('wmt.test_now', p_upto::text, true);
end $$;
SQL

# One session's script: the steps whose time is in [$1, $2).
build() {
  local lo="$1" hi="$2" out="$3" prev='' after
  {
    echo "\\i $w/setup.sql"
    echo "select set_config('walk.seed', '$seed', false) is null;"
    while IFS=$'\t' read -r at due; do
      if [[ "$at" < "$lo" ]]; then prev="$at"; continue; fi
      [[ "$at" < "$hi" ]] || break
      echo "select set_config('wmt.test_now', '$at', false) is null;"
      echo "\\o | cat >> $w/marks.txt"
      echo "select 'STEP $at ' || extract(epoch from clock_timestamp());"
      echo '\o'
      echo 'begin;'
      if [ -n "$prev" ]; then after="'$prev'"; else after=null; fi
      echo "select pg_temp.walk_ticks($after, '$at');"
      echo '\if :ERROR'
      echo '  rollback;'
      echo "  \\o | cat >> $w/marks.txt"
      echo "  select 'TICKSFAILED $at ' || :'LAST_ERROR_SQLSTATE';"
      echo '  \o'
      echo '\else'
      echo '  commit;'
      echo '\endif'
      IFS=, read -ra ids <<< "$due"
      for id in "${ids[@]}"; do
        [ -n "$id" ] || continue
        echo 'begin;'
        echo 'select extract(epoch from clock_timestamp()) as t0, (select coalesce(max(id), 0) from private.job_runs) as runs0 \gset'
        echo "\\i $w/job-$id.sql"
        echo '\if :ERROR'
        echo '  rollback;'
        echo "  \\o | cat >> $w/marks.txt"
        echo "  select 'FAILED $id ' || :'LAST_ERROR_SQLSTATE';"
        echo '  \o'
        echo '\else'
        echo '  commit;'
        echo "  \\o | cat >> $w/marks.txt"
        echo "  select 'DONE $id ' || round((extract(epoch from clock_timestamp()) - :t0)::numeric, 2);"
        # run_job records a job's own error instead of raising it.
        echo "  select 'FAILED $id ' || coalesce(error_code, '?') from private.job_runs where id > :runs0 and not ok;"
        echo '  \o'
        echo '\endif'
      done
      prev="$at"
    done < "$w/plan.tsv"
    echo "\\o | cat >> $w/marks.txt"
    echo "select 'STEP end ' || extract(epoch from clock_timestamp());"
    echo '\o'
    echo "\\o | cat >> $w/private.txt"
    echo "select 'refused tick: ' || user_id || ' ' || day || ' ' || code || ' ' || coalesce(why, '') from walk_refused order by 1;"
    echo "select 'pattern ' || pattern || ': ' || count(*) || ' member-days' from walk_ticked group by pattern order by 1;"
    echo '\o'
  } > "$out"
}
: > "$w/marks.txt"
build '0' "$eve_at" "$w/walk-1.sql"
build "$eve_at" '9' "$w/walk-2.sql"
# walk_ticked lives in the session, so the second session would tick Thursday again for anyone past noon: it starts
# from the first one's last step (build passes it as "after"), so only noons after it count.
psql "$APP_URL" -X -q -A -t -f "$w/walk-1.sql" >"$w/walk-1.log" 2>&1 || stop "the walk's first half stopped ($(code_of "$w/walk-1.log"))"
PGOPTIONS="-c wmt.test_now=$eve_at" psql "$APP_URL" -Xq -v VERBOSITY=sqlstate -f "$oneoff/prayers-apart-eve.sql" >>"$w/private.txt" 2>"$w/eve.log"
st=$?; cat "$w/eve.log" >> "$w/private.txt"
if [ "$st" = 0 ]; then eve='ran at Thursday 19:00 Lagos'; else eve="**refused ($(code_of "$w/eve.log"))**"; red=1; fi
psql "$APP_URL" -X -q -A -t -f "$w/walk-2.sql" >"$w/walk-2.log" 2>&1 || stop "the walk's second half stopped ($(code_of "$w/walk-2.log"))"
echo "- prayers-apart-eve.sql: $eve."

# Each job: how often it ran, ok or its codes, its slowest run. The slowest step, ticks included.
echo
echo '| Job | Runs | Result | Slowest (s) |'
echo '|---|---|---|---|'
awk -F'\t' 'NR == FNR { name[$1] = $2; order[++k] = $1; next }
  $1 == "DONE" { n[$2]++; if (!($2 in slow) || $3 + 0 > slow[$2] + 0) slow[$2] = $3 }
  $1 == "FAILED" { codes[$2] = codes[$2] (index(codes[$2], $3) ? "" : (codes[$2] ? "," : "") $3); bad = 1 }
  END { for (i = 1; i <= k; i++) { j = order[i]
          printf "| %s | %d | %s | %s |\n", name[j], n[j], (j in codes ? "**failed: " codes[j] "**" : "ok"), (j in slow ? slow[j] : "-") } }' \
  "$w/names.tsv" <(tr ' ' '\t' < "$w/marks.txt")
grep -q '^FAILED ' "$w/marks.txt" && red=1
if grep -q '^TICKSFAILED ' "$w/marks.txt"; then echo; echo "**The made-up ticks failed at a step: $(grep '^TICKSFAILED ' "$w/marks.txt" | awk '{print $3}' | sort -u | paste -sd, -).**"; red=1; fi
# A step runs from its mark to the next (the second half's first step also holds the evening script's wait: none).
awk '$1 == "STEP" { if (prev != "" && prev != "end" && $3 - t > max) { max = $3 - t; at = prev } prev = $2; t = $3 }
     END { printf "\nSlowest step: %.1f s, at %s (UTC).\n", max, at }' "$w/marks.txt"

# pg_net's queue is as it was.
if [ "$has_net" = 1 ]; then
  net_after=$(psql "$DB_URL" -XAt -c "select (select count(*) from net.http_request_queue) + (select count(*) from net._http_response)" 2>/dev/null || echo '?')
  [ "$net_after" = "$net_before" ] || { echo; echo '**pg_net'"'"'s queue changed during the walk.**'; red=1; }
fi

# 4. The nine answers.
psql "$APP_URL" -Xq -v VERBOSITY=sqlstate -v pub="$w/pub.txt" -v priv="$w/checks-private.txt" -v walk_to="$to" -v walk_from="$from" -v walk_eve="$eve_at" \
  -v fc_body="$repo/scripts/oneoff/prayers-apart-first-closes-body.sql" -f "$repo/scripts/rehearsal/first-close-checks.sql" \
  >/dev/null 2>"$w/checks.log" || { cat "$w/checks.log" >> "$w/private.txt"; cat "$w/checks-private.txt" >> "$w/private.txt" 2>/dev/null
                                   stop "the checks stopped ($(code_of "$w/checks.log"))"; }
cat "$w/checks-private.txt" >> "$w/private.txt"
echo
echo '| | Asked of Thursday 31 December and Friday 1 January, each in the member'"'"'s own time | Answer |'
echo '|---|---|---|'
ask() {
  local a; a=$(grep "^CHECK|$1|" "$w/pub.txt" | cut -d'|' -f3-)
  case "$a" in
    yes) echo "| $1 | $2 | yes |" ;;
    'yes|none') echo "| $1 | $2 | yes (nobody on the copy was in this case) |" ;;
    *) echo "| $1 | $2 | **no** |"; red=1 ;;
  esac
}
ask 1 'Nobody has two results for a day'
ask 2 'Everyone active has a result, or a known reason for none (joined after it; their 11pm came after the walk)'
ask 3 'Nobody paused or on leave is missed; nobody excused is missed for a prayer'
ask 4 'Nobody is missed for a prayer on their first prayers day'
ask 5 'Each result from 1 January agrees with private.prayers_apart_judge worked out again, and with FIRST-CLOSES'
ask 6 'No family, buddy or admin page, and no notice about someone else, names a prayer'
ask 7 'Thursday closed by the old rule, with the date already set; a day that gave nothing has a known reason (paused, on leave, nothing to tick, free days not started)'
ask 8 'Everyone with a December goal has one on 1 January, or planned January and chose none'
ask 9 'The prayers'"'"' first day: the evening notice once each, one notice at most on Friday, and none to anyone paused that day'
echo
# Asked for by the Reviewer (29 Dec 22:30): a green walk that tested little would be worse than a red one.
if [ "$(grep '^COVER|' "$w/pub.txt")" = 'COVER|yes' ]; then echo "Every kind of day reached Friday's close: yes."
else echo "Every kind of day reached Friday's close: **no**. The answers above tested too little to rely on."; red=1; fi
if [ "$red" = 1 ]; then echo; echo '**Red.** The failing lines are above; the ids and days behind them are in the encrypted details.'; fi
finish
