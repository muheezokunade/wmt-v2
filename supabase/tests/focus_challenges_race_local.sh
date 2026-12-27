#!/usr/bin/env bash
# FOCUS-CHALLENGES: two phones marking the same challenge at the same moment, in two real sessions.
# Both mark Al-Baqarah's first day (one to ayah 20, one to 57): her place ends at 57, and its pages count once.
# Local disposable database only: commits made-up rows with fresh ids each run; no remote, no real identity.
set -uo pipefail
db=${FC_DB:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}
run() { psql "$db" -X -qAt -v ON_ERROR_STOP=1 "$@"; }
tries=${FC_TRIES:-5}
bad=0
want=$(run -c "select count(distinct page) from private.quran_ayahs where surah = 2 and ayah <= 57")
n() { run -c "select n from private.quran_ayahs where surah = $1 and ayah = $2"; }
for i in $(seq 1 "$tries"); do
  r=$(openssl rand -hex 4); sp="$r-0000-4000-8000-000000000001"; A="$r-0000-4000-8000-0000000000a1"
  run -1 >/dev/null <<SQL
insert into auth.users (id, email) values ('$A', 'fc-race-$r@example.test');
insert into public.spaces (id, slug, name) values ('$sp', 'fc-race-$r', 'Focus challenges race, disposable');
insert into public.space_settings (space_id, default_time_zone, use_member_time_zone) values ('$sp', 'UTC', false)
  on conflict (space_id) do update set default_time_zone = 'UTC', use_member_time_zone = false;
insert into public.memberships (space_id, user_id, created_at) values ('$sp', '$A', '2030-01-01');
select set_config('wmt.test_now', '2030-01-10 20:00+00', true) is null;
select set_config('request.jwt.claims', '{"sub":"$A","role":"authenticated"}', true) is null;
set local role authenticated;
select public.start_quran_challenge('$sp', (select id from public.quran_challenges where slug = 'al-baqarah'), 'alone') is null;
SQL
  id=$(run -c "select id from public.quran_readings where space_id = '$sp' and kind = 'challenge'")
  mark() { run -c "begin; select set_config('wmt.test_now', '2030-01-10 20:00+00', true) is null; select set_config('request.jwt.claims', '{\"sub\":\"$A\",\"role\":\"authenticated\"}', true) is null; set local role authenticated; select public.mark_quran_challenge('$sp', '$id', $1) is null; commit;" 2>&1; }
  o1=$(mktemp); o2=$(mktemp)
  mark "$(n 2 20)" > "$o1" & p1=$!
  mark "$(n 2 57)" > "$o2" & p2=$!
  wait $p1; e1=$?; wait $p2; e2=$?
  upto=$(run -c "select max(upto_ayah) = $(n 2 57) and bool_or(read_at is not null) from public.quran_reading_marks where reading_id = '$id'")
  pages=$(run -c "select other_pages from public.quran_reading_days where space_id = '$sp' and user_id = '$A' and day = '2030-01-10'")
  echo "# run $i: exits $e1/$e2, at ayah 57 with the day finished: $upto, other pages $pages (want $want)"
  if [ $e1 -ne 0 ] || [ $e2 -ne 0 ] || [ "$upto" != t ] || [ "$pages" != "$want" ]; then bad=$((bad+1)); cat "$o1" "$o2" | head -3; fi
done
echo "1..1"
if [ $bad -eq 0 ]; then echo "ok 1 - FOCUS-CHALLENGES: two phones marking Al-Baqarah's first day at once: it ends at ayah 57, its $want pages counted once, in $tries of $tries runs"
else echo "not ok 1 - FOCUS-CHALLENGES: $bad of $tries runs lost a mark or counted pages twice"; exit 1; fi
