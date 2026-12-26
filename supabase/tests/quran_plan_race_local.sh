#!/usr/bin/env bash
# QURAN-PLAN: two phones finishing a reader session at the same moment, with a plan running and its action linked.
# Her place moves by one session only (the other is refused as from an old page), and the action is ticked once.
# Local disposable database only: commits made-up rows with fresh ids each run; no remote, no real identity.
set -uo pipefail
db=${QP_DB:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}
run() { psql "$db" -X -qAt -v ON_ERROR_STOP=1 "$@"; }
tries=${QP_TRIES:-5}
bad=0
for i in $(seq 1 "$tries"); do
  r=$(openssl rand -hex 4); sp="$r-0000-4000-8000-000000000001"; A="$r-0000-4000-8000-0000000000a1"
  run -1 >/dev/null <<SQL
insert into auth.users (id, email) values ('$A', 'qp-race-$r@example.test');
insert into public.spaces (id, slug, name) values ('$sp', 'qp-race-$r', 'Quran plan race, disposable');
insert into public.space_settings (space_id, default_time_zone, use_member_time_zone) values ('$sp', 'UTC', false)
  on conflict (space_id) do update set default_time_zone = 'UTC', use_member_time_zone = false;
insert into public.memberships (space_id, user_id, created_at) values ('$sp', '$A', '2030-01-01');
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit) values
  ('$r-0000-4000-8000-0000000000f1', '$sp', '$A', '2030-01-01', 'faith', 'Read', 600, 'pages');
insert into public.tasks (id, space_id, owner_id, goal_id, series_id, title, effective_from) values
  ('$r-0000-4000-8000-0000000000e1', '$sp', '$A', '$r-0000-4000-8000-0000000000f1', '$r-0000-4000-8000-0000000000d1', 'Read the Qur''an', '2030-01-01');
select set_config('wmt.test_now', '2030-01-10 12:00+00', true) is null;
select set_config('request.jwt.claims', '{"sub":"$A","role":"authenticated"}', true) is null;
set local role authenticated;
select public.start_quran_plan('$sp', 'days', null, false, false, '$r-0000-4000-8000-0000000000d1') is null;
SQL
  finish() { run -c "begin; select set_config('wmt.test_now', '2030-01-10 12:00+00', true) is null; select set_config('request.jwt.claims', '{\"sub\":\"$A\",\"role\":\"authenticated\"}', true) is null; set local role authenticated; select public.complete_quran_reading('$sp', gen_random_uuid(), '2030-01-10', 1, 0, 25) is null; commit;" 2>&1; }
  o1=$(mktemp); o2=$(mktemp)
  finish > "$o1" & p1=$!
  finish > "$o2" & p2=$!
  wait $p1; e1=$?; wait $p2; e2=$?
  pages=$(run -c "select coalesce(sum(pages), 0) from public.quran_reading_days where space_id = '$sp'")
  ticks=$(run -c "select count(*) from public.task_days where task_id = '$r-0000-4000-8000-0000000000e1' and done")
  refused=$(cat "$o1" "$o2" | grep -c quran_progress_changed)
  echo "# run $i: exits $e1/$e2, pages $pages, ticked $ticks, refused $refused"
  if [ "$pages" != 25 ] || [ "$ticks" != 1 ] || [ "$refused" != 1 ]; then bad=$((bad+1)); cat "$o1" "$o2" | head -3; fi
done
echo "1..1"
if [ $bad -eq 0 ]; then echo "ok 1 - QURAN-PLAN: two phones finishing a session at once with a plan: the member's place moves once (25 pages), the other is refused, the action ticks once, in $tries of $tries runs"
else echo "not ok 1 - QURAN-PLAN: $bad of $tries runs moved the member's place twice, refused neither, or ticked other than once"; exit 1; fi
