#!/usr/bin/env bash
# F-02 step 2 drill (#478), rehearsed on a FRESH LOCAL database on each pull request that changes it:
# the seed, the guard, two claim-and-report rounds as the Worker would do them, and the report.
# Never staging: it refuses any database that isn't on this machine.
#   bash scripts/staging/drill/rehearse.sh postgresql://postgres:postgres@127.0.0.1:54322/postgres
set -euo pipefail
shopt -s inherit_errexit
DB="${1:?Pass the local database URL}"
case "$DB" in *@127.0.0.1:*|*@localhost:*) ;; *) echo "Rehearsals run on a local database only." >&2; exit 1 ;; esac
cd "$(dirname "$0")"
q() { psql "$DB" -X -qAt -v ON_ERROR_STOP=1 "$@"; }
fail() { echo "REHEARSAL FAILED: $*" >&2; exit 1; }
SINK=https://wmt-push-sink-staging.rehearsal.workers.dev
TAG=rehearsal
account() {   # a local test account with an active WMT membership
  local id
  id=$(q -c "insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
             values (gen_random_uuid(), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '$1', now(), now(), now())
             returning id" | head -1)
  q -c "insert into public.profiles (id) values ('$id') on conflict do nothing" >/dev/null
  q -c "insert into public.memberships (space_id, user_id) select id, '$id' from public.spaces where slug = 'wmt'
        on conflict do nothing" >/dev/null
  echo "$id"
}
seed() { psql "$DB" -X -q -v sink="$SINK" -v p256dh=BKey -v auth=AKey -v tag="$TAG" -v total="$1" -v accounts=50 -f f02-seed.sql; }

echo "== No qa-proof account yet: the seed refuses"
if seed 10 2>/dev/null; then fail "seeded with no test account"; fi

echo "== Three test accounts, one real member with a real device"
a1=$(account qa-proof+901@example.test); a2=$(account qa-proof+902@example.test); a3=$(account qa-proof+903@example.test)
real=$(account someone@example.com)
taken=$(account qa-proof+904@example.test)
q -c "insert into public.push_subscriptions (user_id, endpoint, p256dh, auth) values
      ('$real', 'https://fcm.googleapis.com/fcm/send/real', 'k', 'a'),
      ('$taken', 'https://updates.push.services.mozilla.com/wpush/v2/real', 'k', 'a')" >/dev/null

echo "== Seed 100 reminders"
seed 100
[ "$(q -c "select count(*) from public.push_subscriptions where endpoint like '$SINK/drill/%'")" = 3 ] || fail "expected 3 drill devices (the account with a real device is left out)"
[ "$(q -c "select count(*) from public.push_subscriptions where endpoint like '$SINK/drill/%' and user_id in ('$real', '$taken')")" = 0 ] || fail "a member with a real device got a drill device"
[ "$(q -c "select count(*) from public.notifications where dedupe_key like 'drill:f02:$TAG:%' and urgent and push_status = 'queued'")" = 100 ] || fail "expected 100 urgent queued drill reminders"
[ "$(q -c "select count(distinct user_id) from public.notifications where dedupe_key like 'drill:f02:$TAG:%'")" = 3 ] || fail "the reminders aren't spread across the 3 accounts"
seed 100 >/dev/null
[ "$(q -c "select count(*) from public.notifications where dedupe_key like 'drill:f02:$TAG:%'")" = 100 ] || fail "a second seed with the same tag added reminders"

echo "== The guard: 0 now, 1 with a real member's reminder due"
[ "$(q -v sink="$SINK" -f f02-guard.sql)" = 0 ] || fail "the guard isn't 0 with only drill reminders due"
q -c "insert into public.notifications (space_id, user_id, kind, title, body, dedupe_key)
      select id, '$real', 'system', 'Real', 'Real', 'rehearsal:real' from public.spaces where slug = 'wmt'" >/dev/null
[ "$(q -v sink="$SINK" -f f02-guard.sql)" = 1 ] || fail "the guard missed a real member's due reminder"
q -c "update public.notifications set send_after = now() + interval '1 hour' where dedupe_key = 'rehearsal:real'" >/dev/null
[ "$(q -v sink="$SINK" -f f02-guard.sql)" = 0 ] || fail "the guard counted a reminder due in an hour"

echo "== Two runs as the Worker makes them: claim, then report every one sent"
for run in 1 2; do
  q -c "select public.report_notifications(coalesce(jsonb_agg(jsonb_build_object('id', id, 'sent', true)), '[]'))
          from public.claim_notification_batch(49)" >/dev/null
done
[ "$(q -v tag="$TAG" -f f02-queued.sql)" = 6 ] || fail "expected 6 queued after two runs of 47"
out=$(psql "$DB" -X -v ON_ERROR_STOP=1 -v tag="$TAG" -f f02-report.sql); echo "$out"
[ "$(q -c "select count(*) from public.notifications where dedupe_key like 'drill:f02:$TAG:%' and push_status = 'sent' and sent_at is not null")" = 94 ] || fail "expected 94 sent"
grep -q 'First to last send' <<< "$out" || fail "the report has no timing"
[ "$(q -c "select push_status from public.notifications where dedupe_key = 'rehearsal:real'")" = queued ] || fail "a run took the real member's reminder that isn't due"
echo "REHEARSAL PASSED"
