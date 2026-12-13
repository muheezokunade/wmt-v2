#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
export DB_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres
q() { psql "$DB_URL" -X -qAt -v ON_ERROR_STOP=1 "$@"; }
fixture() {
  q -v email="$1" -v first_name="$2" <<'SQL'
insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
values (gen_random_uuid(), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', :'email', now(), now(), now())
returning id \gset
update public.profiles set first_name = :'first_name' where id = :'id';
insert into public.memberships (space_id, user_id, status)
select id, :'id', 'active' from public.spaces where slug = 'wmt';
SQL
}

fixture wmt-staging-check-recap@example.test Recapcheck
fixture example@example.com Notatest
export CHECK=month-recap FIRST_NAME=Recapcheck
bash run.sh | grep -F 'On-track days: 1 of 1'
bash run.sh | grep -F 'On-track days: 1 of 1'
if FIRST_NAME=Notatest bash run.sh; then
  echo 'The check accepted a non-test account.' >&2
  exit 1
fi

export CHECK=end-season
bash run.sh | grep -F 'Fixture final points: 210'
bash run.sh | grep -F 'Fixture final points: 210'
[ "$(q -c "select count(*) from public.seasons where title like 'Staging check season %'")" = 1 ]
if FIRST_NAME=Notatest bash run.sh; then
  echo 'The season check accepted a non-test account.' >&2
  exit 1
fi

fixture wmt-staging-check-reporter@example.test Reportcheck
fixture wmt-staging-check-moderator@example.test Moderationcheck
q -c "update public.memberships set role = 'moderator' where user_id =
  (select id from auth.users where email = 'wmt-staging-check-moderator@example.test')"
export CHECK=report-post REPORTER_FIRST_NAME=Reportcheck
post=$(bash run.sh | sed -n 's/^Post ID: //p')
[ -n "$post" ]
[ "$(q -v post="$post" <<'SQL'
select id as space_id from public.spaces where slug = 'wmt' \gset
select id as moderator from auth.users where email = 'wmt-staging-check-moderator@example.test' \gset
select set_config('request.jwt.claims', json_build_object('sub', :'moderator', 'role', 'authenticated')::text, false) is not null as claims_set \gset
set role authenticated;
select exists (select 1 from jsonb_array_elements(public.community_review_queue(:'space_id')) as item
               where item->>'id' = :'post');
select public.moderate_community_post(:'post', true) is null as hidden \gset
select not exists (select 1 from jsonb_array_elements(public.community_review_queue(:'space_id')) as item
                   where item->>'id' = :'post');
reset role;
select hidden_at is not null from public.community_posts where id = :'post';
SQL
)" = "$(printf 't\nt\nt')" ]
if REPORTER_FIRST_NAME=Notatest bash run.sh; then
  echo 'The moderation check accepted a non-test reporter.' >&2
  exit 1
fi
if REPORTER_FIRST_NAME=Recapcheck bash run.sh; then
  echo 'The moderation check accepted the author as the reporter.' >&2
  exit 1
fi

export CHECK=notify-once
bash run.sh | grep -F 'repeat added 0'
q -v first_name=Recapcheck -v local_claim=1 -f notify-once.sql | grep -F 'urgent remains due at 23:45'
if FIRST_NAME=Notatest bash run.sh; then
  echo 'The notification check accepted a non-test account.' >&2
  exit 1
fi

export CHECK=bell-count
counts=$(bash run.sh)
grep -F 'Unread before: 0' <<<"$counts"
grep -F 'Unread after insert: 1' <<<"$counts"
grep -F 'Unread after marking the item read: 0' <<<"$counts"
LEAVE_BELL_UNREAD=true bash run.sh | grep -F 'Left unread for the browser check.'
[ "$(q -c "select count(*) from public.notifications where dedupe_key like 'staging-check:bell:%' and read_at is null and push_status = 'off' and email_status = 'off'")" = 1 ]
if FIRST_NAME=Notatest bash run.sh; then
  echo 'The bell check accepted a non-test account.' >&2
  exit 1
fi

export CHECK=pardon-panel FIRST_NAME=
pardon=$(bash run.sh)
grep -F 'PASS: own_pardon denied' <<<"$pardon"
grep -F 'PASS: own_buddy denied' <<<"$pardon"
grep -F 'PASS: two yes votes do not grant' <<<"$pardon"
grep -F 'PASS: three yes votes grant' <<<"$pardon"
grep -F 'PASS: rejected request refunds nothing' <<<"$pardon"
grep -F 'PASS: transaction rolled back' <<<"$pardon"
[ "$(q -c "select count(*) from auth.users where id::text like 'd0600000-%'")" = 0 ]
[ "$(q -c "select count(*) from public.spaces where slug='staging-d06-pardon-proof'")" = 0 ]
bash run.sh | grep -F 'PASS: transaction rolled back'

export CHECK=leave-carry FIRST_NAME=
leave=$(bash run.sh)
grep -F 'PASS: one unused credit carries into next month' <<<"$leave"
grep -F 'PASS: multiple unused months are capped at two credits' <<<"$leave"
grep -F 'PASS: book_ahead denied' <<<"$leave"
grep -F 'PASS: too_far denied' <<<"$leave"
grep -F 'PASS: no_leave_left denied' <<<"$leave"
grep -F 'PASS: transaction rolled back' <<<"$leave"
[ "$(q -c "select count(*) from auth.users where id::text like 'd0610000-%'")" = 0 ]
[ "$(q -c "select count(*) from public.spaces where slug='staging-d06-leave-proof'")" = 0 ]
bash run.sh | grep -F 'PASS: transaction rolled back'

export CHECK=missed-day FIRST_NAME=
missed=$(bash run.sh)
grep -F 'PASS: exactly three items from WMT settings' <<<"$missed"
grep -F 'PASS: disabled buddy and donation settings create no extra items' <<<"$missed"
grep -F 'PASS: ticking_blocked denied' <<<"$missed"
grep -F 'PASS: reflection charged exactly once' <<<"$missed"
grep -F 'PASS: donation charged exactly once' <<<"$missed"
grep -F 'PASS: no buddy bailout ledger entry' <<<"$missed"
grep -F 'PASS: transaction rolled back' <<<"$missed"
[ "$(q -c "select count(*) from auth.users where id::text like 'd0500000-%'")" = 0 ]
[ "$(q -c "select count(*) from public.spaces where slug like 'staging-d05-%-proof'")" = 0 ]
bash run.sh | grep -F 'PASS: transaction rolled back'
