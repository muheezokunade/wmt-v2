#!/usr/bin/env bash
# FOCUS-NIGHT: two phones marking the same night at the same moment, in two real sessions.
# 1. Both mark Al-Mulk (one to ayah 15, one to 30): the mark ends at 30, and its pages count once (3, not 3 + 2).
# 2. One finishes As-Sajdah while the other finishes the last two ayat of Al-Baqarah: the night's action is ticked once.
# Local disposable database only: commits made-up rows with fresh ids each run; no remote, no real identity.
set -uo pipefail
db=${FN_DB:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}
run() { psql "$db" -X -qAt -v ON_ERROR_STOP=1 "$@"; }
tries=${FN_TRIES:-5}
bad1=0; bad2=0
for i in $(seq 1 "$tries"); do
  r=$(openssl rand -hex 4); sp="$r-0000-4000-8000-000000000001"; A="$r-0000-4000-8000-0000000000a1"
  run -1 >/dev/null <<SQL
insert into auth.users (id, email) values ('$A', 'fn-race-$r@example.test');
insert into public.spaces (id, slug, name) values ('$sp', 'fn-race-$r', 'Focus night race, disposable');
insert into public.space_settings (space_id, default_time_zone, use_member_time_zone) values ('$sp', 'UTC', false)
  on conflict (space_id) do update set default_time_zone = 'UTC', use_member_time_zone = false;
insert into public.memberships (space_id, user_id, created_at) values ('$sp', '$A', '2030-01-01');
insert into private.focus_night_people (user_id) values ('$A');
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit) values
  ('$r-0000-4000-8000-0000000000f1', '$sp', '$A', '2030-01-01', 'faith', 'Recite at night', 30, 'nights');
insert into public.tasks (id, space_id, owner_id, goal_id, series_id, title, effective_from) values
  ('$r-0000-4000-8000-0000000000e1', '$sp', '$A', '$r-0000-4000-8000-0000000000f1', '$r-0000-4000-8000-0000000000d1', 'Night recitation', '2030-01-01');
select set_config('wmt.test_now', '2030-01-10 20:00+00', true) is null;
select set_config('request.jwt.claims', '{"sub":"$A","role":"authenticated"}', true) is null;
set local role authenticated;
select public.set_focus_night('$sp', true, false, '$r-0000-4000-8000-0000000000d1', null) is null;
SQL
  id() { run -c "select id from public.quran_readings where space_id = '$sp' and kind = 'night' order by position offset $1 limit 1"; }
  n() { run -c "select n from private.quran_ayahs where surah = $1 and ayah = $2"; }
  mulk=$(id 0); sajdah=$(id 1); baqarah=$(id 2)
  mark() { run -c "begin; select set_config('wmt.test_now', '2030-01-10 20:00+00', true) is null; select set_config('request.jwt.claims', '{\"sub\":\"$A\",\"role\":\"authenticated\"}', true) is null; set local role authenticated; select public.mark_focus_reading('$sp', '$1', $2) is null; commit;" 2>&1; }
  o1=$(mktemp); o2=$(mktemp)
  mark "$mulk" "$(n 67 15)" > "$o1" & p1=$!
  mark "$mulk" "$(n 67 30)" > "$o2" & p2=$!
  wait $p1; e1=$?; wait $p2; e2=$?
  upto=$(run -c "select upto_ayah = $(n 67 30) and read_at is not null from public.quran_reading_marks where reading_id = '$mulk'")
  pages=$(run -c "select other_pages from public.quran_reading_days where space_id = '$sp' and user_id = '$A' and day = '2030-01-10'")
  echo "# run $i, Al-Mulk twice: exits $e1/$e2, to ayah 30 and finished: $upto, other pages $pages"
  if [ $e1 -ne 0 ] || [ $e2 -ne 0 ] || [ "$upto" != t ] || [ "$pages" != 3 ]; then bad1=$((bad1+1)); cat "$o1" "$o2" | head -3; fi
  mark "$sajdah" "$(n 32 30)" > "$o1" & p1=$!
  mark "$baqarah" "$(n 2 286)" > "$o2" & p2=$!
  wait $p1; e1=$?; wait $p2; e2=$?
  ticks=$(run -c "select count(*) from public.task_days where task_id = '$r-0000-4000-8000-0000000000e1' and day = '2030-01-10' and done")
  echo "# run $i, the last two at once: exits $e1/$e2, ticked $ticks"
  if [ $e1 -ne 0 ] || [ $e2 -ne 0 ] || [ "$ticks" != 1 ]; then bad2=$((bad2+1)); cat "$o1" "$o2" | head -3; fi
done
echo "1..2"
if [ $bad1 -eq 0 ]; then echo "ok 1 - FOCUS-NIGHT: two phones marking Al-Mulk at once: it ends at ayah 30, its 3 pages counted once, in $tries of $tries runs"
else echo "not ok 1 - FOCUS-NIGHT: $bad1 of $tries runs lost a mark or counted pages twice"; fi
if [ $bad2 -eq 0 ]; then echo "ok 2 - FOCUS-NIGHT: the last two read on two phones at once tick the night's action once, in $tries of $tries runs"
else echo "not ok 2 - FOCUS-NIGHT: $bad2 of $tries runs ticked it other than once"; fi
[ $bad1 -eq 0 ] && [ $bad2 -eq 0 ]
