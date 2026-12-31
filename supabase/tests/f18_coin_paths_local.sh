#!/usr/bin/env bash
# F-18: two real sessions against the coin paths, on a local disposable database only.
# It commits synthetic rows (fresh ids each run) and has no remote parameter, app request,
# real identity or connector. Usage: f18_coin_paths_local.sh [g1|g2|g3|g4|all]
# F18_DB overrides the database (default: the Supabase CLI's local database, as F-04 uses).
set -uo pipefail
db=${F18_DB:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}
run() { psql "$db" -X -qAt -v ON_ERROR_STOP=1 "$@"; }
group=${1:-all}
failures=0; count=0
ok()     { count=$((count+1)); echo "ok $count - $1"; }
not_ok() { count=$((count+1)); failures=$((failures+1)); echo "not ok $count - $1"; }

# A fresh synthetic Space per check: members A and B are buddies, C is a third member, P1-P3 are
# pardon panel reviewers. Ids start with a random 8-hex prefix so reruns never collide.
new_space() {
  r=$(openssl rand -hex 4)
  sp="$r-0000-4000-8000-000000000001"; fam="$r-0000-4000-8000-000000000002"
  A="$r-0000-4000-8000-0000000000a1"; B="$r-0000-4000-8000-0000000000b1"; C="$r-0000-4000-8000-0000000000c1"
  run >/dev/null <<SQL
begin;
insert into auth.users (id, email) select ('$r-0000-4000-8000-0000000000' || s)::uuid, 'f18-$r-' || s || '@example.test'
  from unnest(array['a1','b1','c1','d1','d2','d3']) s;
update public.profiles set gender = 'sister', time_zone = 'UTC' where id::text like '$r-%';
insert into public.spaces (id, slug, name) values ('$sp', 'f18-$r', 'F18 two-session, disposable');
insert into public.space_settings (space_id, miss_reflection_note, miss_buddy_note, blocked_day_is_missed, standin_pardon)
values ('$sp', ${miss_items:-false}, false, ${miss_items:-false}, true)
on conflict (space_id) do update set miss_reflection_note = excluded.miss_reflection_note, miss_buddy_note = false,
  blocked_day_is_missed = excluded.blocked_day_is_missed, standin_pardon = true;
insert into public.memberships (space_id, user_id, created_at) select '$sp', id, '2030-01-01' from auth.users where id::text like '$r-%';
insert into public.buddy_families (id, space_id, name) values ('$fam', '$sp', 'F18 fictional family');
insert into public.buddy_pairs (space_id, family_id, member_a, member_b, kind, started_on) values ('$sp', '$fam', '$A', '$B', 'buddy', '2030-01-01');
insert into public.pardon_reviewers (space_id, user_id) select '$sp', id from auth.users where id::text ~ '^$r-.*-0000000000d[123]$';
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit)
select ('$r-0000-4000-8000-0000000000f' || n)::uuid, '$sp', u::uuid, '2030-01-01', 'faith', 'F18 goal', 30, 'days'
  from (values (1, '$A'), (2, '$B')) v(n, u);
insert into public.tasks (id, space_id, owner_id, goal_id, title, effective_from)
select ('$r-0000-4000-8000-0000000000e' || n)::uuid, '$sp', u::uuid, ('$r-0000-4000-8000-0000000000f' || g)::uuid, 'F18 action', '2030-01-01'
  from (values (1, '$A', 1), (2, '$A', 1), (3, '$B', 2)) v(n, u, g);
commit;
SQL
}
task() { echo "$r-0000-4000-8000-0000000000e$1"; }
coins() { run -c "select coalesce((select coins from public.member_stats where space_id='$sp' and user_id='$1'), 0)"; }
credit() { run -c "insert into public.coin_ledger (space_id, user_id, amount, reason, key) values ('$sp', '$1', $2, 'F18 seed', 'f18-seed-' || gen_random_uuid())" >/dev/null; }
# Ticks made before the lock (as the app does, through set_task_done as the owner).
tick() { # $1 user, $2 task no, $3 day, $4 done, $5 ticked_at, [$6 now, for a late sync]
  run >/dev/null <<SQL
begin;
select set_config('wmt.test_now', '${6:-$5}', true) is null;
select set_config('request.jwt.claims', json_build_object('sub', '$1', 'role', 'authenticated')::text, true) is null;
set local role authenticated;
select public.set_task_done('$(task "$2")', '$3', $4, gen_random_uuid(), '$5');
commit;
SQL
}
# SYNC-LATER: a member's own late untick can't make a counted day missed any more, so the engine's take-back is tested with
# the untick written as a correction (the lock's trigger off for that one statement); the day is judged again by its caller.
correct_untick() { # $1 task no, $2 day, $3 ticked_at
  run >/dev/null <<SQL
begin;
alter table public.task_days disable trigger task_days_lock;
update public.task_days set done = false, ticked_at = '$3' where task_id = '$(task "$1")' and day = '$2';
alter table public.task_days enable trigger task_days_lock;
commit;
SQL
}
close_day() { run -c "begin; select set_config('wmt.test_now', '$3', true) is null; select private.close_member_day('$sp', '$1', '$2'); commit;" >/dev/null; }
# Reconstruction for this Space: every balance equals its ledger sum, none is negative, and every
# day and buddy key nets to what day_results says.
reconstruction_errors() {
  run <<SQL
with expected as (
  select r.user_id, 'day:' || r.day as key, case r.status when 'perfect' then 3 when 'met' then 1 else 0 end as target
    from public.day_results r where r.space_id = '$sp'
  union all
  select case when p.member_a = r.user_id then p.member_b else p.member_a end, 'buddy:' || r.user_id || ':' || r.day,
         case when r.status = 'perfect' then 1 else 0 end
    from public.day_results r
    join public.buddy_pairs p on p.space_id = r.space_id and p.kind = 'buddy' and r.user_id in (p.member_a, p.member_b)
     and p.started_on <= r.day and (p.ended_on is null or r.day < p.ended_on)
   where r.space_id = '$sp'),
net as (select e.*, (select coalesce(sum(l.amount), 0) from public.coin_ledger l where l.space_id = '$sp' and l.user_id = e.user_id
                       and (l.key = e.key or l.key like e.key || ':c%')) as got from expected e)
select (select count(*) from net where got <> target)
     + (select count(*) from public.member_stats m where m.space_id = '$sp'
         and (m.coins < 0 or m.coins <> (select coalesce(sum(amount), 0) from public.coin_ledger l where l.space_id = m.space_id and l.user_id = m.user_id)));
SQL
}

# Two sessions. Session one runs $2 and holds its transaction open for $3 seconds; session two
# starts only once session one is holding, then runs $4. Each statement runs as $5/$6 (a user id,
# or "system" for the schedule's own role). Sets one_rc, two_rc, one_out, two_out.
session() { # name, sql, hold, actor, now
  local who=""
  if [ "$4" != system ]; then
    who="select set_config('request.jwt.claims', json_build_object('sub', '$4', 'role', 'authenticated')::text, true) is null; set local role authenticated;"
  fi
  run <<SQL
begin;
set local statement_timeout = '20s';
select set_config('application_name', 'f18-$1', true) is null;
select set_config('wmt.test_now', '$5', true) is null;
$who
select 'done: ' || coalesce(($2)::text, 'null');
select pg_sleep($3);
commit;
SQL
}
two_at_once() { # label, sql1, actor1, sql2, actor2, now
  local o1; o1=$(mktemp)
  session "$1-one" "$2" 3 "$3" "$6" > "$o1" 2>&1 & local p=$!
  local seen=
  for i in $(seq 1 80); do
    if [ "$(run -c "select exists(select from pg_stat_activity where application_name='f18-$1-one' and wait_event='PgSleep')")" = t ]; then seen=1; break; fi
    if ! kill -0 "$p" 2>/dev/null; then break; fi
    sleep .1
  done
  two_out=$(session "$1-two" "$4" 0 "$5" "$6" 2>&1); two_rc=$?
  wait "$p"; one_rc=$?; one_out=$(cat "$o1")
  [ -n "$seen" ] || one_out="(never held) $one_out"
  echo "# $1"
  echo "#   one: exit $one_rc $(grep -E '^done|ERROR' <<<"$one_out" | tr '\n' ' ')"
  echo "#   two: exit $two_rc $(grep -E '^done|ERROR' <<<"$two_out" | tr '\n' ' ')"
}
# Both started together, neither waiting for the other (for lock-order problems).
together() { # label, sql1, actor1, sql2, actor2, now
  local o1 o2; o1=$(mktemp); o2=$(mktemp)
  session "$1-one" "$2" 0 "$3" "$6" > "$o1" 2>&1 & local p1=$!
  session "$1-two" "$4" 0 "$5" "$6" > "$o2" 2>&1 & local p2=$!
  wait "$p1"; one_rc=$?; wait "$p2"; two_rc=$?
  one_out=$(cat "$o1"); two_out=$(cat "$o2")
  echo "# $1"
  echo "#   one: exit $one_rc $(grep -E '^done|ERROR' <<<"$one_out" | tr '\n' ' ')"
  echo "#   two: exit $two_rc $(grep -E '^done|ERROR' <<<"$two_out" | tr '\n' ' ')"
}
clean() { ! grep -qiE 'deadlock|could not serialize|timeout|duplicate key' <<<"$one_out$two_out"; }

# ---------------------------------------------------------------------------------------------
# Group 1: day and buddy awards and their corrections.
g1() {
  # 1a. SYNC-LATER: two late unticks of the same counted day at once, each of which would make it missed: both are refused and
  # nothing changes.
  new_space
  tick "$A" 1 2030-01-10 true '2030-01-10 12:00+00'; tick "$A" 2 2030-01-10 true '2030-01-10 12:00+00'
  close_day "$A" 2030-01-10 '2030-01-10 23:10+00'
  two_at_once g1a-refused "public.set_task_done('$(task 1)', '2030-01-10', false, gen_random_uuid(), '2030-01-10 20:00+00')" "$A" \
                          "public.set_task_done('$(task 2)', '2030-01-10', false, gen_random_uuid(), '2030-01-10 20:30+00')" "$A" '2030-01-11 00:10+00'
  local st; st=$(run -c "select status from public.day_results where space_id='$sp' and user_id='$A' and day='2030-01-10'")
  local kept; kept=$(run -c "select count(*) from public.task_days where task_id in ('$(task 1)', '$(task 2)') and day='2030-01-10' and done")
  if grep -q day_locked <<<"$one_out" && grep -q day_locked <<<"$two_out" && clean && [ "$st" = perfect ] && [ "$kept" = 2 ] \
     && [ "$(reconstruction_errors)" = 0 ] && [ "$(coins "$A")/$(coins "$B")" = 3/1 ]; then
    ok "SYNC-LATER: two late unticks at once that would each make a counted day missed are both refused; the day, its ticks and the coins stay"
  else not_ok "SYNC-LATER: two late unticks at once (status $st, still ticked $kept of 2, coins A $(coins "$A") B $(coins "$B"), reconstruction errors $(reconstruction_errors))"; fi

  # The same closed day corrected, and judged again by two sessions at once.
  correct_untick 1 2030-01-10 '2030-01-10 20:00+00'; correct_untick 2 2030-01-10 '2030-01-10 20:30+00'
  two_at_once g1a "private.close_member_day('$sp', '$A', '2030-01-10')" system \
                  "private.close_member_day('$sp', '$A', '2030-01-10')" system '2030-01-11 00:10+00'
  st=$(run -c "select status from public.day_results where space_id='$sp' and user_id='$A' and day='2030-01-10'")
  if [ $one_rc -eq 0 ] && [ $two_rc -eq 0 ] && clean && [ "$st" = missed ] && [ "$(reconstruction_errors)" = 0 ] && [ "$(coins "$A")/$(coins "$B")" = 0/0 ]; then
    ok "F18-G1 lock: a corrected day judged again twice at once is corrected once; the day is missed, +3 and the buddy's +1 are taken back"
  else not_ok "F18-G1 lock: two corrections at once (status $st, coins A $(coins "$A") B $(coins "$B"), reconstruction errors $(reconstruction_errors))"; fi

  # 1b. A correction that takes back B's buddy coin while B spends at the same moment.
  new_space
  tick "$A" 1 2030-01-10 true '2030-01-10 12:00+00'; tick "$A" 2 2030-01-10 true '2030-01-10 12:00+00'
  close_day "$A" 2030-01-10 '2030-01-10 23:10+00'           # B: +1
  credit "$B" 99                                             # B: 100
  local item; item=$(run -c "insert into public.miss_items (space_id, member_id, owner_id, day, kind, due_at, min_seconds)
    values ('$sp', '$B', '$B', '2030-01-09', 'reflection_note', '2030-01-20', 300) returning id")
  correct_untick 1 2030-01-10 '2030-01-10 20:00+00'
  two_at_once g1b "private.close_member_day('$sp', '$A', '2030-01-10')" system \
                  "public.bail_out_miss_item('$item')" "$B" '2030-01-11 00:10+00'
  # Either order is fine as long as nothing is overdrawn and the ledger rebuilds the balance. If the
  # take-back lands first B has 99 and the 100-coin bail-out is refused; if the spend lands first
  # the take-back finds 0 and forgives the coin.
  if [ $one_rc -eq 0 ] && clean && [ "$(reconstruction_errors)" = 0 ] && [ "$(coins "$B")" -ge 0 ] \
     && { [ $two_rc -eq 0 ] || grep -q 'not_enough_coins' <<<"$two_out"; }; then
    ok "F18-G1 lock: a buddy-coin take-back and the buddy's own spend at once never overdraw (B ends at $(coins "$B"), ledger rebuilds it)"
  else not_ok "F18-G1 lock: take-back vs spend (B $(coins "$B"), reconstruction errors $(reconstruction_errors))"; fi

  # 1c. Both buddies' perfect days close at the same moment (late syncs, or a sync during the schedule).
  local deadlocks=0 tries=5
  for i in $(seq 1 $tries); do
    new_space
    credit "$A" 5; credit "$B" 5
    tick "$A" 1 2030-01-10 true '2030-01-10 12:00+00'; tick "$A" 2 2030-01-10 true '2030-01-10 12:00+00'
    tick "$B" 3 2030-01-10 true '2030-01-10 12:00+00'
    together "g1c-$i" "private.close_member_day('$sp', '$A', '2030-01-10')" system \
                      "private.close_member_day('$sp', '$B', '2030-01-10')" system '2030-01-11 09:00+00'
    grep -q 'deadlock detected' <<<"$one_out$two_out" && deadlocks=$((deadlocks+1))
    [ "$(reconstruction_errors)" = 0 ] || deadlocks=$((deadlocks+100))
  done
  if [ $deadlocks -eq 0 ]; then
    ok "F18-G1 lock: two buddies' days closing at the same moment both close ($tries of $tries runs)"
  else not_ok "F18-01: two buddies' days closing at the same moment deadlock and one close is rolled back ($deadlocks of $tries runs)"; fi
}

# ---------------------------------------------------------------------------------------------
# Group 2: missed-day penalties, review and coin bail-outs.
miss_setup() { # A missed 10 Jan; she owes a voice note (100 to bail out) and a donation (50). D1 is an admin.
  miss_items=true new_space
  run >/dev/null <<SQL
update public.space_settings set miss_pledge_kobo = 100000 where space_id = '$sp';
update public.memberships set role = 'admin' where space_id = '$sp' and user_id = '$r-0000-4000-8000-0000000000d1';
insert into public.files (id, space_id, owner_id, kind, mime, size_bytes, duration_seconds)
values ('$r-0000-4000-8000-0000000000aa', '$sp', '$A', 'reflection_note', 'audio/webm', 1000, 300);
SQL
  tick "$A" 2 2030-01-10 true '2030-01-10 12:00+00'          # one of her two actions: 50%, so missed
  close_day "$A" 2030-01-10 '2030-01-10 23:05+00'          # AUD-01: late syncs below stay within 2 hours of the lock
  note=$(run -c "select id from public.miss_items where space_id='$sp' and member_id='$A' and kind='reflection_note'")
  gift=$(run -c "select id from public.miss_items where space_id='$sp' and member_id='$A' and kind='donation'")
  R="$r-0000-4000-8000-0000000000d1"
}
item_state() { run -c "select status || case when bailed_at is null then '' else ' (bailed_at set)' end from public.miss_items where id='$1'"; }
bail_errors() { # every bail-out key nets to its item's state
  run -c "select count(*) from public.miss_items i where i.space_id='$sp' and (select coalesce(sum(l.amount),0) from public.coin_ledger l
    where l.space_id=i.space_id and l.user_id=i.owner_id and (l.key='bail:'||i.id or l.key like 'bail:'||i.id||':c%'))
    <> case when i.status='bailed_out' then -(case i.kind when 'reflection_note' then 100 else 50 end) else 0 end"
}
g2() {
  # 2a. One balance, two items at once: 120 coins, voice note (100) and donation (50).
  miss_setup; credit "$A" 120
  two_at_once g2a "public.bail_out_miss_item('$note')" "$A" "public.bail_out_miss_item('$gift')" "$A" '2030-01-11 10:00+00'
  if [ $one_rc -eq 0 ] && [ $two_rc -ne 0 ] && grep -q not_enough_coins <<<"$two_out" && clean && [ "$(coins "$A")" = 20 ] \
     && [ "$(bail_errors)" = 0 ] && [ "$(reconstruction_errors)" = 0 ]; then
    ok "F18-G2 lock: two bail-outs on one balance at once: the first is charged, the second refused, 20 left"
  else not_ok "F18-G2 lock: two bail-outs on one balance (A $(coins "$A"), bail errors $(bail_errors))"; fi

  # 2b. A bails out her submitted note while an admin confirms it (F18-03).
  miss_setup; credit "$A" 100
  run >/dev/null <<SQL
begin; select set_config('wmt.test_now','2030-01-10 23:10+00',true) is null;
select set_config('request.jwt.claims', json_build_object('sub','$A','role','authenticated')::text, true) is null; set local role authenticated;
select public.submit_miss_item('$note', '$r-0000-4000-8000-0000000000aa'); commit;
SQL
  two_at_once g2b "public.bail_out_miss_item('$note')" "$A" "public.review_miss_item('$note', true, null)" "$R" '2030-01-10 23:20+00'
  local st; st=$(item_state "$note")
  # Then the day turns out to have counted (an offline tick made before the lock syncs).
  tick "$A" 1 2030-01-10 true '2030-01-10 20:00+00' '2030-01-11 00:30+00'
  local after; after=$(coins "$A"); local st2; st2=$(item_state "$note")
  echo "#   after both: $st, A has 0 coins; then 10 Jan counts: note $st2, A has $after"
  if [ $one_rc -eq 0 ] && [ $two_rc -ne 0 ] && grep -q not_submitted <<<"$two_out" && [ "$(bail_errors)" = 0 ] && [ "$after" -ge 100 ]; then
    ok "F18-03 bail-out vs review: the admin's confirm is refused (not_submitted); when the day counts the 100 coins come back"
  else not_ok "F18-03 bail-out vs review: the confirm overwrote the bail-out ($st); when the day counts A gets nothing back ($after coins)"; fi

  # 2c. A bails out an open note while submitting it from another device (F18-03).
  miss_setup; credit "$A" 100
  two_at_once g2c "public.bail_out_miss_item('$note')" "$A" "public.submit_miss_item('$note', '$r-0000-4000-8000-0000000000aa')" "$A" '2030-01-11 07:00+00'
  st=$(item_state "$note")
  if [ $one_rc -eq 0 ] && [ $two_rc -ne 0 ] && grep -q not_open <<<"$two_out" && [ "$st" = 'bailed_out (bailed_at set)' ]; then
    ok "F18-03 bail-out vs submit: the submit is refused (not_open) and the note stays bailed out"
  else not_ok "F18-03 bail-out vs submit: the submit overwrote the bail-out: $st, charged 100 and now waiting for review"; fi

  # 2d. A bails out while a late sync makes the day count (refund) at the same moment.
  miss_setup; credit "$A" 100
  two_at_once g2d "public.bail_out_miss_item('$note')" "$A" \
                  "public.set_task_done('$(task 1)', '2030-01-10', true, gen_random_uuid(), '2030-01-10 20:00+00')" "$A" '2030-01-10 23:30+00'
  st=$(item_state "$note")
  if [ $one_rc -eq 0 ] && [ $two_rc -eq 0 ] && clean && [ "$(bail_errors)" = 0 ] && [ "$(reconstruction_errors)" = 0 ] && [ "$(coins "$A")" = 103 ]; then
    ok "F18-G2 lock: a bail-out and the sync that refunds it at once: charged then refunded once (103 = 100 + 3 for the now-perfect day), note $st"
  else not_ok "F18-G2 lock: bail-out vs refund (A $(coins "$A"), note $st, bail errors $(bail_errors))"; fi
}

# ---------------------------------------------------------------------------------------------
# Group 3: pardons, expiry, leave and extensions.
g3() {
  # 3a. Leave: one leave day left this month, two bookings for different days at once.
  new_space
  run -c "update public.space_settings set leave_credits_per_month = 1, leave_credits_max = 1 where space_id = '$sp'" >/dev/null
  two_at_once g3a "public.book_leave('$sp', '2030-01-20')" "$A" "public.book_leave('$sp', '2030-01-21')" "$A" '2030-01-11 09:00+00'
  local booked; booked=$(run -c "select count(*) from public.leave_days where space_id = '$sp' and user_id = '$A' and status = 'booked'")
  if [ "$booked" = 1 ] && grep -q no_leave_left <<<"$one_out$two_out"; then
    ok "F18-G3 lock: two leave bookings at once with one day left: one booked, one refused (no_leave_left)"
  else not_ok "F18-05: two leave bookings at once with one day left: both booked ($booked days, allowance 1)"; fi

  # 3b. Pardon: B stands in for A's missed day; a panel vote and the expiry job at the same moment.
  new_space; credit "$B" 10
  run >/dev/null <<SQL
insert into public.day_results (space_id, user_id, day, status, tasks_total, tasks_done, pct) values ('$sp', '$A', '2030-01-10', 'missed', 2, 0, 0);
begin; select set_config('wmt.test_now', '2030-01-11 09:00+00', true) is null;
select set_config('request.jwt.claims', json_build_object('sub', '$B', 'role', 'authenticated')::text, true) is null; set local role authenticated;
select public.request_pardon('$sp', '$A', '2030-01-10'); commit;
SQL
  local req; req=$(run -c "select id from public.pardon_requests where space_id = '$sp'")
  # Two yes votes already in; the third (deciding) vote races the 7-day expiry.
  run -c "insert into public.pardon_votes (request_id, space_id, reviewer_id, yes) values ('$req', '$sp', '$r-0000-4000-8000-0000000000d1', true)" >/dev/null
  run -c "update public.pardon_requests set created_at = now() - interval '8 days' where id = '$req'" >/dev/null
  two_at_once g3b "public.vote_pardon('$req', true)" "$r-0000-4000-8000-0000000000d2" "private.expire_pardons()" system '2030-01-11 10:00+00'
  local st aud ref; st=$(run -c "select status from public.pardon_requests where id = '$req'")
  aud=$(run -c "select string_agg(action, ',' order by action) from public.audit_log where target_id = '$req' and action <> 'pardon.requested'")
  ref=$(run -c "select coalesce(sum(amount), 0) from public.coin_ledger where space_id = '$sp' and user_id = '$B' and key like 'pardon:%'")
  echo "#   request $st, audit: $aud, B's pardon coins net: $ref"
  if [ "$st" = granted ] && [ "$aud" = pardon.granted ] && [ "$ref" = 5 ] && [ "$(reconstruction_errors)" = 0 ]; then
    ok "F18-G3 lock: a deciding vote and the expiry job at once: granted once (B nets +5), the expiry skips it, one decision audited"
  elif [ "$st" = rejected ] && [ "$aud" = pardon.expired ] && [ "$ref" = 0 ] && [ "$(reconstruction_errors)" = 0 ]; then
    ok "F18-G3 lock: a deciding vote and the expiry job at once: expired once (B refunded to net 0), the late vote refused"
  else not_ok "F18-G3 lock: vote vs expiry ended $st, audit $aud, B nets $ref"; fi

  # 3c. Two panel members cast the deciding votes at once.
  new_space; credit "$B" 10
  run >/dev/null <<SQL
insert into public.day_results (space_id, user_id, day, status, tasks_total, tasks_done, pct) values ('$sp', '$A', '2030-01-10', 'missed', 2, 0, 0);
begin; select set_config('wmt.test_now', '2030-01-11 09:00+00', true) is null;
select set_config('request.jwt.claims', json_build_object('sub', '$B', 'role', 'authenticated')::text, true) is null; set local role authenticated;
select public.request_pardon('$sp', '$A', '2030-01-10'); commit;
SQL
  req=$(run -c "select id from public.pardon_requests where space_id = '$sp'")
  run -c "insert into public.pardon_votes (request_id, space_id, reviewer_id, yes) values ('$req', '$sp', '$r-0000-4000-8000-0000000000d1', true)" >/dev/null
  two_at_once g3c "public.vote_pardon('$req', true)" "$r-0000-4000-8000-0000000000d2" "public.vote_pardon('$req', true)" "$r-0000-4000-8000-0000000000d3" '2030-01-11 10:00+00'
  st=$(run -c "select status from public.pardon_requests where id = '$req'")
  ref=$(run -c "select coalesce(sum(amount), 0) from public.coin_ledger where space_id = '$sp' and user_id = '$B' and key like 'pardon:%'")
  local day; day=$(run -c "select status from public.day_results where space_id = '$sp' and user_id = '$A' and day = '2030-01-10'")
  if [ "$st" = granted ] && [ "$ref" = 5 ] && [ "$day" = pardoned ] && grep -q decided <<<"$two_out" && clean; then
    ok "F18-G3 lock: two deciding votes at once: granted once, B paid +15 once (net +5), A's day pardoned, the second vote refused (decided)"
  else not_ok "F18-G3 lock: two deciding votes ended $st, B nets $ref, A's day $day"; fi

  # 3d. A donation extension asked twice at once (two devices).
  miss_setup
  two_at_once g3d "public.request_extension('donation', '$gift', 'F18 synthetic reason')" "$A" \
                  "public.request_extension('donation', '$gift', 'F18 synthetic reason')" "$A" '2030-01-11 09:00+00'
  local reqs; reqs=$(run -c "select count(*) from public.extension_requests where miss_item_id = '$gift'")
  if [ "$reqs" = 1 ] && grep -q already_asked <<<"$two_out"; then
    ok "F18-G3 lock: the same extension asked twice at once: one request, the second refused (already_asked)"
  else not_ok "F18-G3 lock: extension asked twice at once made $reqs requests"; fi
}

# ---------------------------------------------------------------------------------------------
# Group 4: rewards (XP) and the historical import.
g4() {
  # 4a. Two small awards at once when only 5 XP of the day's 30 cap is left.
  new_space
  run -c "insert into public.xp_ledger (space_id, user_id, amount, reason, key, day) values ('$sp', '$A', 25, 'quiet_check', 'f18-seed', '2030-01-10')" >/dev/null
  two_at_once g4a "private.award_xp('$sp', '$A', 'quiet_check', 'f18-q1', '2030-01-10')" system \
                  "private.award_xp('$sp', '$A', 'quiet_check', 'f18-q2', '2030-01-10')" system '2030-01-10 20:00+00'
  local capped total; capped=$(run -c "select sum(amount) from public.xp_ledger where space_id='$sp' and user_id='$A' and day='2030-01-10'")
  total=$(run -c "select xp from public.member_stats where space_id='$sp' and user_id='$A'")
  if [ "$capped" = 30 ] && [ "$total" = 30 ] && clean; then
    ok "F18-G4 lock: two capped awards at once with 5 XP of the cap left: the day stops at 30 XP"
  else not_ok "F18-G4 lock: two capped awards at once ended at $capped XP for the day (cap 30), total $total"; fi

  # 4b. The same member's history run twice at once (an operator re-running a half-done move).
  local o="$r-0000-4000-8000-0000000000aa" email="f18-$r-moved@example.test" u="$r-0000-4000-8000-0000000000ab"
  run >/dev/null <<SQL
begin;
insert into auth.users (id, email) values ('$u', '$email');
insert into migration.old_users (id, email, is_active) values ('$o', '$email', true);
insert into migration.old_user_profiles (user_id, display_name, gender) values ('$o', 'Synthetic F18', 'female');
insert into migration.old_goals (id, user_id, pillar, text, schedule, start_date, end_date)
  values ('$r-0000-4000-8000-0000000000ac', '$o', 'Learning', 'Read 10 pages', '{}', '2026-11-01', '2026-11-03');
insert into migration.old_coin_transactions (id, user_id, amount, reason, ref_date) values
  ('$r-0000-4000-8000-0000000000ad', '$o', 30, 'synthetic old award', '2026-11-01'),
  ('$r-0000-4000-8000-0000000000ae', '$o', -12, 'synthetic old spend', '2026-11-02');
select set_config('wmt.test_now', '2026-11-04 09:00+00', true) is null;
select migration.run('$email') is not null;
commit;
SQL
  two_at_once g4b "migration.run_history('$email', '2026-11-03')" system "migration.run_history('$email', '2026-11-03')" system '2026-11-04 09:00+00'
  local coins_u rows days; coins_u=$(run -c "select coins from public.member_stats where user_id='$u'")
  rows=$(run -c "select count(*) from public.coin_ledger where user_id='$u' and key like 'legacy:%'")
  days=$(run -c "select count(*) from migration.id_map where old_table='closed_day' and old_id like '$u:%'")
  if [ $one_rc -eq 0 ] && [ $two_rc -eq 0 ] && clean && [ "$coins_u" = 18 ] && [ "$rows" = 2 ] && [ "$days" = 2 ]; then
    ok "F18-G4 lock: the same member's history run twice at once: each old coin row once (18 coins), each day closed once"
  else not_ok "F18-G4 lock: history run twice at once: coins $coins_u, legacy rows $rows, days $days"; fi
}

# ---------------------------------------------------------------------------------------------
# Payment paths: two sessions on the same money at once.
pay_space() { # new_space plus a NGN 5,000 plan; A active and paid (Paystack) to 1 Apr 2027; D1 admin, D2 owner.
  new_space
  O="$r-0000-4000-8000-0000000000d2"; D="$r-0000-4000-8000-0000000000d1"
  run >/dev/null <<SQL
begin;
update public.memberships set role = 'admin' where space_id = '$sp' and user_id = '$D';
update public.memberships set role = 'owner' where space_id = '$sp' and user_id = '$O';
insert into public.member_plans (id, space_id, name, amount_kobo) values ('$r-0000-4000-8000-0000000000b9', '$sp', 'Monthly', 500000);
insert into public.subscriptions (id, space_id, user_id, plan_id, status, current_period_start, current_period_end, next_charge_at)
  values ('$r-0000-4000-8000-0000000000f9', '$sp', '$A', '$r-0000-4000-8000-0000000000b9', 'active', '2027-03-01 10:00+00', '2027-04-01 10:00+00', '2027-04-01 10:00+00');
insert into public.invoices (id, space_id, user_id, subscription_id, kind, amount_kobo, currency, status, due_at, paid_at, period_start, period_end)
  values ('$r-0000-4000-8000-0000000000c9', '$sp', '$A', '$r-0000-4000-8000-0000000000f9', 'membership', 500000, 'NGN', 'paid',
          '2027-03-01 10:00+00', '2027-03-01 10:00+00', '2027-03-01 10:00+00', '2027-04-01 10:00+00');
insert into public.payments (space_id, user_id, invoice_id, reference, amount_kobo, status, created_at, paid_at, verified_at, paystack_id, channel)
  values ('$sp', '$A', '$r-0000-4000-8000-0000000000c9', 'f18-$r-march', 500000, 'success', '2027-03-01 10:00+00', '2027-03-01 10:00+00', '2027-03-01 10:00+00',
          ('x' || substr('$r', 1, 7))::bit(28)::int, 'card');
commit;
SQL
}
sub_state() { run -c "select status || ' to ' || to_char(current_period_end at time zone 'UTC', 'DD Mon') from public.subscriptions where space_id='$sp' and user_id='$A' order by created_at desc limit 1"; }
# Opens a checkout for A on the test clock and prints its reference. The database stamps created_at from the real
# clock, and F18-12 compares that with when the other payment was verified, so it is put on the test clock too:
# otherwise every payment these tests make looks like one left open before March's was paid (AUD-04).
checkout() { # $1 now
  run <<SQL | grep '^ref:' | cut -d: -f2-
begin;
select set_config('wmt.test_now', '$1', true) is null;
with opened as materialized (select public.begin_membership_payment('$sp', '$A', 'f18-$r@example.test') ->> 'reference' as ref)
select 'ref:' || ref from opened;
update public.payments set created_at = '$1' where space_id = '$sp' and user_id = '$A' and status = 'pending';
commit;
SQL
}
verified() { echo "jsonb_build_object('status','success','amount',500000,'currency','NGN','id',$2,'paid_at','$1')"; }
gp() {
  # p-a. The same verified payment delivered twice at once (webhook and the verify call).
  pay_space
  local ref; ref=$(checkout '2027-03-28 10:00+00')
  two_at_once pa "public.apply_payment_success('$ref', $(verified '2027-03-28 10:05+00' 1$RANDOM))" system \
                 "public.apply_payment_success('$ref', $(verified '2027-03-28 10:05+00' 2$RANDOM))" system '2027-03-28 10:05+00'
  if [ $one_rc -eq 0 ] && [ $two_rc -eq 0 ] && grep -q 'done: applied' <<<"$one_out" && grep -q 'done: already' <<<"$two_out" \
     && [ "$(sub_state)" = 'active to 01 May' ] && [ "$(run -c "select count(*) from public.audit_log where space_id='$sp' and action='payment.succeeded'")" = 1 ]; then
    ok "F18-P lock: the same payment applied twice at once: applied once, already once, one month added (to 01 May)"
  else not_ok "F18-P lock: same payment twice at once: $(sub_state)"; fi

  # p-b. A refund and a chargeback for the same payment at once.
  pay_space
  two_at_once pb "public.apply_payment_reversal('f18-$r-march', 'refund', 500000, 5$RANDOM)" system \
                 "public.apply_payment_reversal('f18-$r-march', 'chargeback', 500000, null)" system '2027-03-10 10:00+00'
  local rows; rows=$(run -c "select count(*) from public.refunds where space_id='$sp'")
  if [ $one_rc -eq 0 ] && [ $two_rc -eq 0 ] && grep -q 'done: already' <<<"$two_out" && [ "$rows" = 1 ] && [ "$(sub_state)" = 'past_due to 10 Mar' ]; then
    ok "F18-P lock: a refund and a chargeback on one payment at once: reversed once, one refund row, the month taken back once"
  else not_ok "F18-P lock: refund vs chargeback: $rows refund rows, $(sub_state)"; fi

  # p-c. She pays from Membership just as the blocking job runs on her lapsed membership.
  pay_space
  run -c "update public.subscriptions set status='past_due', grace_ends_at='2027-04-06 10:00+00' where space_id='$sp' and user_id='$A'" >/dev/null
  ref=$(checkout '2027-04-06 11:00+00')
  two_at_once pc "public.apply_payment_success('$ref', $(verified '2027-04-06 11:00+00' 3$RANDOM))" system "private.block_lapsed_memberships()" system '2027-04-06 11:00+00'
  # SAME-DATE (996500): paid at noon on 6 April, before that day's 11pm, so the month keeps its date: to 01 May.
  if [ $one_rc -eq 0 ] && [ $two_rc -eq 0 ] && [ "$(sub_state)" = 'active to 01 May' ]; then
    ok "F18-P lock: a payment and the blocking job at once: she ends active to 01 May (SAME-DATE), not blocked"
  else not_ok "F18-P lock: payment vs blocking: $(sub_state)"; fi

  # p-d. The owner records the same cash payment twice at once (double tap).
  pay_space
  two_at_once pd "public.admin_mark_membership_paid('$sp', '$A', 'f18-cash-$r')" "$O" "public.admin_mark_membership_paid('$sp', '$A', 'f18-cash-$r')" "$O" '2027-03-20 10:00+00'
  if [ $one_rc -eq 0 ] && [ $two_rc -eq 0 ] && [ "$(run -c "select count(*) from public.payments where reference='f18-cash-$r'")" = 1 ] && [ "$(sub_state)" = 'active to 01 May' ]; then
    ok "F18-P lock: the same manual payment recorded twice at once: one payment, one month added (to 01 May)"
  else not_ok "F18-P lock: manual payment twice at once: $(run -c "select count(*) from public.payments where reference='f18-cash-$r'") payments, $(sub_state)"; fi

  # p-e. The owner asks for the same refund twice at once, from two devices (OWNER-ONLY, 800000: refunds are the owner's).
  pay_space
  local pid; pid=$(run -c "select id from public.payments where reference='f18-$r-march'")
  two_at_once pe "public.reserve_admin_refund('$sp', '$pid', '$O', 'F18 synthetic one')" system "public.reserve_admin_refund('$sp', '$pid', '$O', 'F18 synthetic two')" system '2027-03-10 10:00+00'
  if [ $one_rc -eq 0 ] && [ $two_rc -eq 0 ] && [ "$(run -c "select count(*) from public.refunds where payment_id='$pid'")" = 1 ] \
     && [ "$(run -c "select count(*) from public.audit_log where target_id='$pid' and action='payment.refund_requested'")" = 1 ]; then
    ok "F18-P lock: two refund requests for one payment at once: one request, audited once"
  else not_ok "F18-P lock: two refund requests at once: $(run -c "select count(*) from public.refunds where payment_id='$pid'") requests"; fi

  # p-f. The owner settles the same exit charge twice at once, from two devices (OWNER-ONLY: settling is the owner's).
  pay_space
  run >/dev/null <<SQL
begin; select set_config('wmt.test_now','2027-03-20 10:00+00',true) is null;
select set_config('request.jwt.claims', json_build_object('sub','$A','role','authenticated')::text, true) is null; set local role authenticated;
select public.cancel_membership('$sp', $(run -c "begin; select set_config('wmt.test_now','2027-03-20 10:00+00',true) is null; select (private.exit_quote('$sp', '$A') ->> 'amount_kobo'); commit;" | grep -v '^t$' | tail -1)); commit;
SQL
  local ex; ex=$(run -c "select id from public.membership_exits where space_id='$sp'")
  # Leaving is free since 20270222280000, so a new exit has no charge. An admin still settles a charge from before,
  # so give this one the old ₦5,000 and race that.
  run >/dev/null -c "update public.membership_exits set amount_kobo = 500000 where id = '$ex'"
  two_at_once pf "public.admin_settle_membership_exit('$sp', '$ex', 'collected', 'F18 synthetic cash')" "$O" "public.admin_settle_membership_exit('$sp', '$ex', 'collected', 'F18 synthetic cash')" "$O" '2027-03-20 11:00+00'
  if [ -n "$ex" ] && [ $one_rc -eq 0 ] && grep -q exit_unavailable <<<"$two_out" && [ "$(run -c "select count(*) from public.audit_log where target_id='$ex' and action='membership.exit_fee_settled'")" = 1 ]; then
    ok "F18-P lock: one exit charge settled twice at once: settled once, the second refused, audited once"
  else not_ok "F18-P lock: exit settled twice at once (exit '$ex')"; fi

  # p-g. She cancels while a renewal she started is being paid.
  pay_space
  ref=$(checkout '2027-03-28 10:00+00')
  two_at_once pg "public.apply_payment_success('$ref', $(verified '2027-03-28 10:05+00' 4$RANDOM))" system "public.cancel_membership('$sp', 2000000)" "$A" '2027-03-28 10:05+00'
  local live exits; live=$(run -c "select count(*) from public.subscriptions where space_id='$sp' and user_id='$A' and status not in ('cancelled','ended')")
  exits=$(run -c "select coalesce(max(to_char(access_until at time zone 'UTC','DD Mon')),'none') from public.membership_exits where space_id='$sp'")
  echo "#   live subscriptions: $live; exit access until: $exits; $(sub_state)"
  if [ $one_rc -eq 0 ] && [ "$live" -le 1 ] && { [ $two_rc -ne 0 ] || [ "$exits" = '01 May' ]; }; then
    ok "F18-P lock: a cancel racing a renewal payment: never two live memberships, and the exit covers what was paid"
  else not_ok "F18-P lock: cancel vs renewal payment: $live live subscriptions, exit access to $exits, while paid $(sub_state)"; fi
}

case "$group" in
  g1) g1 ;;
  g2) g2 ;;
  g3) g3 ;;
  g4) g4 ;;
  p) gp ;;
  all) g1; g2; g3; g4; gp ;;
  *) echo "unknown group $group"; exit 2 ;;
esac
echo "1..$count"
exit $(( failures > 0 ))
