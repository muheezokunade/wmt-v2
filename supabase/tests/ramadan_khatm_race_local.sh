#!/usr/bin/env bash
# RAMADAN: the family khatm under load (Reviewer, 26 Dec 22:35). Three races, each run several times:
#   1. two people take the same juz at once: one gets it, the other is told it's taken;
#   2. two phones mark the same juz at once: its pages count once in other_pages;
#   3. a page is marked while the nightly job frees the juz: the mark wins, and the juz stays theirs.
# Local disposable database only: commits made-up rows with fresh ids each run; no remote, no real identity.
set -uo pipefail
db=${RK_DB:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}
run() { psql "$db" -X -qAt -v ON_ERROR_STOP=1 "$@"; }
tries=${RK_TRIES:-5}
now="2027-02-15 12:00+00"
bad1=0; bad2=0; bad3=0
as() { echo "begin; select set_config('wmt.test_now', '$now', true) is null; select set_config('request.jwt.claims', '{\"sub\":\"$1\",\"role\":\"authenticated\"}', true) is null; set local role authenticated; $2 commit;"; }
for i in $(seq 1 "$tries"); do
  r=$(openssl rand -hex 4); sp="$r-0000-4000-8000-000000000001"; fam="$r-0000-4000-8000-0000000000f1"
  A="$r-0000-4000-8000-0000000000a1"; B="$r-0000-4000-8000-0000000000b1"; K="$r-0000-4000-8000-0000000000c1"
  run -1 >/dev/null <<SQL
insert into auth.users (id, email) values ('$A', 'rk-a-$r@example.test'), ('$B', 'rk-b-$r@example.test');
insert into public.spaces (id, slug, name) values ('$sp', 'rk-race-$r', 'Ramadan khatm race, disposable');
insert into public.space_settings (space_id, default_time_zone, use_member_time_zone) values ('$sp', 'UTC', false)
  on conflict (space_id) do update set default_time_zone = 'UTC', use_member_time_zone = false;
insert into public.memberships (space_id, user_id, created_at) values ('$sp', '$A', '2027-01-01'), ('$sp', '$B', '2027-01-01');
insert into public.buddy_families (id, space_id, name) values ('$fam', '$sp', 'Race');
insert into public.buddy_family_members (space_id, family_id, user_id, joined_on) values ('$sp', '$fam', '$A', '2027-01-01'), ('$sp', '$fam', '$B', '2027-01-01');
insert into public.quran_readings (id, space_id, family_id, kind, from_ayah, to_ayah, starts_on, ramadan_year)
values ('$K', '$sp', '$fam', 'family_khatm', 1, 6236, '2027-02-08', 1448);
SQL
  # 1. The same juz, at once.
  o1=$(mktemp); o2=$(mktemp)
  run -c "$(as "$A" "select public.take_juz('$sp', '$K', 7) is null;")" > "$o1" 2>&1 & p1=$!
  run -c "$(as "$B" "select public.take_juz('$sp', '$K', 7) is null;")" > "$o2" 2>&1 & p2=$!
  wait $p1; wait $p2
  takers=$(run -c "select count(*) from public.quran_khatm_juz where reading_id = '$K' and juz = 7 and freed_at is null")
  taken=$(cat "$o1" "$o2" | grep -c juz_taken)
  echo "# run $i, race 1: takers $takers, told taken $taken"
  if [ "$takers" != 1 ] || [ "$taken" != 1 ]; then bad1=$((bad1+1)); cat "$o1" "$o2" | head -4; fi
  holder=$(run -c "select user_id from public.quran_khatm_juz where reading_id = '$K' and juz = 7 and freed_at is null")

  # 2. Two phones marking the same juz to page 130 (juz 7 starts on page 121): 10 pages, once.
  run -c "$(as "$holder" "select public.mark_juz('$sp', '$K', 7, 130) is null;")" > "$o1" 2>&1 & p1=$!
  run -c "$(as "$holder" "select public.mark_juz('$sp', '$K', 7, 130) is null;")" > "$o2" 2>&1 & p2=$!
  wait $p1; wait $p2
  pages=$(run -c "select coalesce(sum(other_pages), 0) from public.quran_reading_days where space_id = '$sp'")
  echo "# run $i, race 2: other pages $pages"
  if [ "$pages" != 10 ]; then bad2=$((bad2+1)); cat "$o1" "$o2" | head -4; fi

  # 3. Stale since the 10th, then a page marked while the nightly job runs: the mark holds the lock first.
  run -c "update public.quran_khatm_juz set taken_on = '2027-02-10', last_read_on = '2027-02-10' where reading_id = '$K' and juz = 7" >/dev/null
  run -c "$(as "$holder" "select public.mark_juz('$sp', '$K', 7, 131) is null; select pg_sleep(1) is null;")" > "$o1" 2>&1 & p1=$!
  sleep 0.3
  run -c "begin; select set_config('wmt.test_now', '$now', true) is null; select private.free_stale_juz(); commit;" > "$o2" 2>&1 & p2=$!
  wait $p1; wait $p2
  state=$(run -c "select coalesce(freed_why, 'held') || ':' || upto_page from public.quran_khatm_juz where reading_id = '$K' and juz = 7 order by taken_at desc limit 1")
  echo "# run $i, race 3: $state"
  if [ "$state" != "held:131" ]; then bad3=$((bad3+1)); cat "$o1" "$o2" | head -4; fi
  rm -f "$o1" "$o2"
done
echo "1..3"
if [ $bad1 -eq 0 ]; then echo "ok 1 - RAMADAN: two people taking the same juz at once: one gets it, the other is told it's taken, in $tries of $tries runs"
else echo "not ok 1 - RAMADAN: $bad1 of $tries runs gave a juz two takers or told neither"; fi
if [ $bad2 -eq 0 ]; then echo "ok 2 - RAMADAN: two phones marking the same juz at once: its pages count once, in $tries of $tries runs"
else echo "not ok 2 - RAMADAN: $bad2 of $tries runs counted a juz's pages twice"; fi
if [ $bad3 -eq 0 ]; then echo "ok 3 - RAMADAN: a page marked while the nightly job frees the juz: the juz stays theirs, in $tries of $tries runs"
else echo "not ok 3 - RAMADAN: $bad3 of $tries runs freed a juz while a page was being marked"; fi
[ $((bad1 + bad2 + bad3)) -eq 0 ]
