#!/usr/bin/env bash
# REST-MOVE (Reviewer, #830 26 Dec 06:26 and 07:12): proves scripts/migration/rest-move.sql on a local disposable database,
# made-up people only. The old app's deactivated accounts come in switched off ('deactivated'), so an admin can reactivate
# them: history, ticks, coins, goals as past
# goals and paid months; no family, no pair, no admin; nothing sent, owed or due; no missed day at the nightly close; no
# change to anyone already here, even with someone ticking during the run; an email that already has an account here is
# left out and counted; a dry run by default. Then Admin shows them, Join refuses them as it refuses anyone deactivated,
# and an admin reactivates one. Exit 1 on any failure.
set -uo pipefail
db=${REST_DB:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}
cd "$(dirname "$0")/../.."
here=$(pwd)
work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
cp scripts/migration/rest-move.sql "$work"/
fail=0
ok() { if [ "$2" = "$3" ]; then echo "ok - $1"; else echo "not ok - $1 (got '$2', want '$3')"; fail=1; fi; }
# Saturday 2 January 2027, 11:00 Lagos: daytime.
export PGOPTIONS="-c wmt.test_now=2027-01-02T10:00:00Z"
q() { psql "$db" -X -qAt -v ON_ERROR_STOP=1 "$@"; }
r=$(openssl rand -hex 3)
id() { echo "$1$r-0000-4000-8000-0000000000$2"; }
# Old accounts: A and B move; C has an account here already (left out); D is active in the old app; E is never found.
A=$(id a0 01); B=$(id b0 02); C=$(id c0 03); D=$(id d0 04)
H=$(id e0 05)   # someone already in WMT, who ticks during the run
W=$(id e1 15)   # the owner here (reactivating someone is owner-only since OWNER-ONLY)
md5() { q -c "select md5('$1')"; }
mA=$(md5 "$A"); mB=$(md5 "$B"); mC=$(md5 "$C"); mD=$(md5 "$D"); mE=$(md5 "$(id f0 06)")

q >/dev/null <<SQL || { echo "not ok - the made-up rows"; exit 1; }
insert into auth.users (id, email, created_at) values ('$H', 'rest-here-$r@example.test', now() - interval '30 days'),
  (gen_random_uuid(), 'rest-c-$r@example.test', now() - interval '5 days');
insert into auth.users (id, email, created_at) values ('$W', 'rest-admin-$r@example.test', now() - interval '30 days');
insert into public.memberships (space_id, user_id) select id, '$H' from public.spaces where slug = 'wmt';
-- The group's owner: the one already there (this database may hold other tests' rows), or W.
insert into public.memberships (space_id, user_id, role) select s.id, '$W', 'owner' from public.spaces s
 where s.slug = 'wmt' and not exists (select 1 from public.memberships m where m.space_id = s.id and m.role = 'owner' and m.status = 'active');
insert into public.goals (id, space_id, owner_id, month, title, pillar, target_value, target_unit)
  select '$(id e3 17)', id, '$H', date '2027-01-01', 'Read daily', 'faith', 31, 'days' from public.spaces where slug = 'wmt';
insert into public.tasks (id, space_id, owner_id, goal_id, title, effective_from, amount)
  select '$(id e2 16)', id, '$H', '$(id e3 17)', 'Read a page', date '2026-12-01', 1 from public.spaces where slug = 'wmt';
insert into migration.old_users (id, email, is_active, is_admin, created_at) values
  ('$A', 'rest-a-$r@example.test', false, true, '2026-03-01'),
  ('$B', 'rest-b-$r@example.test', false, false, '2026-03-01'),
  ('$C', 'rest-c-$r@example.test', false, false, '2026-03-01'),
  ('$D', 'rest-d-$r@example.test', true, false, '2026-03-01');
insert into migration.old_onboarding_profiles (user_id, preferred_name, gender) values ('$A', 'Restone', 'female'), ('$B', 'Resttwo', 'male');
insert into migration.old_families (id, name) values ('$(id f1 07)', 'Rest family $r');
insert into migration.old_family_members (user_id, family_id, assigned_at) values ('$A', '$(id f1 07)', '2026-03-02');
insert into migration.old_goals (id, user_id, pillar, text, schedule, start_date, end_date, non_negotiable) values
  ('$(id 9a 08)', '$A', 'Faith', 'Read 2 pages of Qur''an', '{}', '2026-10-01', null, false),
  ('$(id 9b 09)', '$B', 'Health', 'Walk 20 minutes', '{}', '2026-11-01', null, false);
insert into migration.old_checkins (id, goal_id, user_id, date, completed) values
  ('$(id 8a 10)', '$(id 9a 08)', '$A', '2026-10-02', true), ('$(id 8b 11)', '$(id 9a 08)', '$A', '2026-12-20', true),
  ('$(id 8c 12)', '$(id 9b 09)', '$B', '2026-11-03', true);
insert into migration.old_membership_payments (id, user_id, month_start, amount, confirmed, confirmed_at) values
  ('$(id 7a 13)', '$A', '2026-12-15', 5000, true, '2026-12-15');
insert into migration.old_penalties (id, user_id, date, kind, settled_at) values ('$(id 6a 14)', '$A', '2026-12-01', 'voice_note', null);
SQL

# Everyone else's state, the same way the script sees it.
others() { q -c "select md5(concat_ws('|',
  (select string_agg(m::text, ',' order by m.id) from public.memberships m where m.user_id not in (select a.id from auth.users a where a.email like 'rest-_-$r@%')),
  (select count(*) from public.memberships where status = 'active'),
  (select string_agg(g::text, ',' order by g.id) from public.goals g where g.owner_id = '$H'),
  (select string_agg(x::text, ',' order by x.id) from public.buddy_family_members x),
  (select string_agg(x::text, ',' order by x.id) from public.buddy_pairs x),
  (select string_agg(x::text, ',' order by x.id) from public.miss_items x where x.owner_id not in (select a.id from auth.users a where a.email like 'rest-_-$r@%')),
  (select count(*) from public.notifications), (select count(*) from public.whatsapp_messages)))"; }
before=$(others)
run() { (cd "$work" && psql "$db" -X -q -v ON_ERROR_STOP=1 -v ids="$1" -v expect="$2" "${@:3}" -f rest-move.sql) 2>&1; }

# Refused lists.
out=$(run "$mA,$mE" 2 -v step=emails); ok "a ref that isn't found stops it" "$(grep -c 'found 1 of the 2' <<<"$out")" 1
out=$(run "$mA,$mD" 2 -v step=emails); ok "an account active in the old app stops it" "$(grep -c 'still active in the old app' <<<"$out")" 1
out=$(PGOPTIONS="-c wmt.test_now=2027-01-02T22:00:00Z" run "$mA" 1 -v step=emails); ok "never at night" "$(grep -c 'daytime only' <<<"$out")" 1

# The emails step: C's email already has an account here, so only A and B are listed.
out=$(run "$mA,$mB,$mC" 3 -v step=emails)
ok "the list: 3 listed, 1 left out (an account here), 2 to move" "$(grep -cE '^ *3 \| +1 \| +2 \|' <<<"$out")" 1
ok "the emails file has A and B only" "$(cd "$work" && tail -n +2 users_to_move.csv | wc -l | tr -d ' ')" 2
rm -f "$work/users_to_move.csv"

# The dry run (the default): every check, then nothing stays.
since=$(q -c "select now()")
out=$(run "$mA,$mB,$mC" 3 -v step=move -v since="$since")
ok "the dry run passes every check" "$(grep -c 'Every check passes' <<<"$out")" 1
ok "the dry run leaves nothing" "$(q -c "select count(*) from migration.id_map where old_table = 'users' and old_id in ('$A', '$B')")" 0
ok "and no account behind" "$(q -c "select count(*) from auth.users where email in ('rest-a-$r@example.test', 'rest-b-$r@example.test')")" 0

# create-accounts.mjs (no email sent), then the real one, while H ticks in another session halfway through.
q -c "insert into auth.users (id, email) values (gen_random_uuid(), 'rest-a-$r@example.test'), (gen_random_uuid(), 'rest-b-$r@example.test')" >/dev/null
( run "$mA,$mB,$mC" 3 -v step=move -v since="$since" -v apply=yes -v pause=3 > "$work/run.out" ) &
mover=$!
sleep 1.5
q -c "insert into public.task_days (space_id, task_id, owner_id, day, done, ticked_at, mutation_id)
      select space_id, id, owner_id, date '2027-01-02', true, now(), gen_random_uuid() from public.tasks where id = '$(id e2 16)'" >/dev/null
wait "$mover"; out=$(cat "$work/run.out")
ok "the real run moves them, though H ticked during it" "$(grep -c 'Moved.' <<<"$out")" 1
ok "and H's tick is kept" "$(q -c "select count(*) from public.task_days where owner_id = '$H' and day = date '2027-01-02' and done")" 1
[ "$fail" = 0 ] || echo "$out" | grep -iE 'error|nothing was moved' | head -5
uA=$(q -c "select id from auth.users where email = 'rest-a-$r@example.test'"); uB=$(q -c "select id from auth.users where email = 'rest-b-$r@example.test'")
us="'$uA','$uB'"
ok "both are switched off, as members" "$(q -c "select string_agg(status || '/' || role, ',' order by status) from public.memberships where user_id in ($us)")" "deactivated/member,deactivated/member"
ok "each with a switched-off record from the move day, no family, no membership" "$(q -c "select count(*) from public.member_deactivations where user_id in ($us) and reactivated_at is null and from_day = date '2027-01-02' and family_id is null and subscription_id is null and reason = 'Came over from the old app, switched off'")" 2
ok "the old admin is not an admin" "$(q -c "select count(*) from public.memberships where user_id = '$uA' and role <> 'member'")" 0
ok "no family, no pair" "$(q -c "select (select count(*) from public.buddy_family_members where user_id in ($us)) + (select count(*) from public.buddy_pairs where member_a in ($us) or member_b in ($us))")" 0
ok "their ticks came" "$(q -c "select count(*) from public.task_days where owner_id in ($us) and done")" 3
ok "their goals are past goals" "$(q -c "select count(*) from public.goals where owner_id in ($us) and month >= date '2027-01-01' and dropped_from is null")" 0
ok "the month A paid is in her payments" "$(q -c "select count(*) from public.payments where user_id = '$uA' and reference like 'legacy-%'")" 1
ok "and no fee runs on to fall due" "$(q -c "select count(*) from public.subscriptions where user_id in ($us) and status not in ('cancelled', 'ended')")" 0
ok "nothing owed: their old items came settled or void" "$(q -c "select count(*) from public.miss_items where (owner_id in ($us) or member_id in ($us)) and status in ('open', 'submitted')")" 0
ok "C, whose email has an account here, isn't touched" "$(q -c "select count(*) from public.memberships m join auth.users a on a.id = m.user_id where a.email = 'rest-c-$r@example.test'")" 0
ok "nobody else changed, and nothing was sent" "$(others)" "$before"
out=$(run "$mA,$mB" 2 -v step=emails); ok "a second run is refused: they have moved already" "$(grep -c 'have moved already' <<<"$out")" 1
# Admin shows them, as switched off.
W=$(q -c "select m.user_id from public.memberships m join public.spaces s on s.id = m.space_id and s.slug = 'wmt' where m.role = 'owner' and m.status = 'active'")
claims="{\"sub\":\"$W\",\"role\":\"authenticated\",\"aal\":\"aal2\"}"
sp=$(q -c "select id from public.spaces where slug = 'wmt'")
asadmin() { q -c "set role authenticated; select set_config('request.jwt.claims', '$claims', false); $1" | tail -1; }
ok "Admin's members list shows both, switched off" "$(asadmin "select count(*) from jsonb_array_elements(public.admin_members('$sp')) e where e ->> 'user_id' in ('$uA', '$uB') and e ->> 'membership_status' = 'deactivated'")" 2

# The nightly close (on the next day): no day of theirs closes, so nothing is missed or owed.
days=$(q -c "select count(*) || '/' || count(*) filter (where status = 'missed') from public.day_results where user_id in ($us)")
items=$(q -c "select count(*) from public.miss_items where owner_id in ($us) or member_id in ($us)")
PGOPTIONS="-c wmt.test_now=2027-01-03T08:00:00Z" q -c "select private.close_due_days()" >/dev/null
ok "the nightly close closes no day of theirs" "$(q -c "select count(*) || '/' || count(*) filter (where status = 'missed') from public.day_results where user_id in ($us)")" "$days"
ok "and nothing new is owed after it" "$(q -c "select count(*) from public.miss_items where owner_id in ($us) or member_id in ($us)")" "$items"
ok "rules first, waiting for them" "$(q -c "select count(*) from private.rules_first where user_id in ($us) and first_day is null and since = date '2027-01-02'")" 2
ok "not counted among the members" "$(q -c "select count(*) from public.memberships m join public.spaces s on s.id = m.space_id and s.slug = 'wmt' where m.status = 'active' and m.user_id in ($us)")" 0

# Join says to them what it says to anyone deactivated.
ok "Join refuses them as deactivated" "$(q -c "select private.join_membership('$sp', '$uA', 'member', '{}'::jsonb)" 2>&1 | grep -c 'deactivated')" 1
# An admin reactivates A: her days count from tomorrow, the days switched off are pauses, nothing old owed, no family.
ok "Reactivate works" "$(asadmin "select public.reactivate_member('$sp', '$uA'); select status from public.memberships where space_id = '$sp' and user_id = '$uA'")" active
ok "the record says she's back" "$(q -c "select count(*) from public.member_deactivations where user_id = '$uA' and reactivated_at is not null and reactivated_by = '$W'")" 1
ok "the whole Welcome, not the old app's" "$(q -c "select count(*) from public.onboarding where user_id = '$uA' and from_old_app")" 0
ok "nothing old owed, no family" "$(q -c "select (select count(*) from public.miss_items where owner_id = '$uA' and status in ('open', 'submitted')) + (select count(*) from public.buddy_family_members where user_id = '$uA')")" 0
ok "B stays switched off" "$(q -c "select status from public.memberships where space_id = '$sp' and user_id = '$uB'")" deactivated
# A doesn't open the app for a week after she's reactivated: no day of hers counts until she accepts the rules.
for d in 04 05 06 07 08 09 10; do PGOPTIONS="-c wmt.test_now=2027-01-${d}T08:00:00Z" q -c "select private.close_due_days()" >/dev/null; done
ok "a week unopened: no day missed" "$(q -c "select count(*) from public.day_results where user_id = '$uA' and day > date '2027-01-02' and status = 'missed'")" 0
ok "nothing owed for it" "$(q -c "select count(*) from public.miss_items where (owner_id = '$uA' or member_id = '$uA') and status in ('open', 'submitted')")" 0
ok "and still waiting for the rules" "$(q -c "select count(*) from private.rules_first where user_id = '$uA' and first_day is null")" 1

exit "$fail"
