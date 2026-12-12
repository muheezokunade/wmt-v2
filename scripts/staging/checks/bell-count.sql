\set ON_ERROR_STOP on
begin isolation level repeatable read;
\ir pick-member.sql

select space_id, user_id, gen_random_uuid()::text as item
from check_member \gset
select 'Staging bell check · ' || left(:'item', 8) as title \gset
select set_config('request.jwt.claims', json_build_object('sub', :'user_id', 'role', 'authenticated')::text, true) is not null as claims_set \gset

-- Use the same RLS and due/unread filters as the browser bell.
set local role authenticated;
select count(*) as unread_before from public.notifications where read_at is null and send_after <= now() \gset
reset role;
insert into public.notifications (id, space_id, user_id, kind, title, body, url, dedupe_key, push_status, email_status)
values (:'item', :'space_id', :'user_id', 'system', :'title', 'Synthetic inbox item', '/today',
        'staging-check:bell:' || :'item', 'off', 'off');

set local role authenticated;
select count(*) as unread_after from public.notifications where read_at is null and send_after <= now() \gset
select :'unread_after'::bigint = :'unread_before'::bigint + 1 as rose \gset
\if :rose
\else
do $$begin raise exception 'Expected the fixture unread count to rise by exactly one.'; end$$;
\endif

select 'Inbox item: ' || :'title';
select 'Unread before: ' || :'unread_before';
select 'Unread after insert: ' || :'unread_after';
\if :leave_bell_unread
select 'Left unread for the browser check. Refresh Today as the same fixture; the bell should rise by one. Open the bell, then tap the exact inbox item above. Back on Today, the bell should return to the baseline (no badge if zero).';
\else
select public.mark_notifications_read(array[:'item'::uuid]) = 1 as marked \gset
select count(*) as unread_read from public.notifications where read_at is null and send_after <= now() \gset
select :'marked'::boolean and :'unread_read'::bigint = :'unread_before'::bigint as returned \gset
\if :returned
\else
do $$begin raise exception 'Expected the new item alone to be marked read and the count to return to baseline.'; end$$;
\endif
select 'Unread after marking the item read: ' || :'unread_read';
select 'To repeat in the app, sign in as this fixture and note the bell count on Today. Run bell-count with Leave the bell item unread checked. Refresh Today, open the bell and tap the new item named in the summary. The badge should return to baseline.';
\endif
commit;
