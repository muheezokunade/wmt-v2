-- D-20 (Builder (Claude 3), #27, 12 Dec): a STAGING qa-proof test member asks for more time on an
-- open missed-day donation and on a membership renewal in grace, each with a reason, so the Space
-- owner can approve one and decline the other in Admin → Extensions. Then d20-check reads the result.
-- qa-proof+N@example.test members only, with no membership of their own yet (make one with
-- d11-new-member): this gives them a synthetic membership in grace with no card, so nothing is ever
-- charged. The rows are written as request_extension writes them, but the owner's push is NOT sent
-- (it would reach a real person); the requests show in Admin → Extensions all the same. Audited.
--   psql -v first_name=<who> -f ...
\set ON_ERROR_STOP on
begin;
\ir pick-member.sql
select email ~ '^qa-proof\+\d+@example\.test$' as is_proof from target \gset
\if :is_proof
\else
  do $$ begin raise exception 'Only qa-proof test members (qa-proof+N@example.test). Make one with d11-new-member.'; end $$;
\endif
select t.user_id as uid, t.space_id as sid, private.member_time_zone(t.space_id, t.user_id) as tz,
       exists (select 1 from public.subscriptions s where s.space_id = t.space_id and s.user_id = t.user_id
                and s.status not in ('cancelled', 'ended')) as has_membership,
       (select p.id from public.member_plans p where p.space_id = t.space_id and p.active order by p.created_at limit 1) as plan_id
  from target t \gset
\if :has_membership
  do $$ begin raise exception 'They already have a membership: use a fresh test member from d11-new-member.'; end $$;
\endif
select :'plan_id' = '' as no_plan \gset
\if :no_plan
  do $$ begin raise exception 'The Space has no active plan to give them a membership on.'; end $$;
\endif

-- 1. An open ₦5,000 missed-day donation on a free day two or more days ago, due in 3 days.
insert into public.miss_items (space_id, owner_id, member_id, day, kind, due_at, amount_kobo, status)
select :'sid', :'uid', :'uid', d.day, 'donation', date_trunc('minute', now()) + interval '3 days', 500000, 'open'
  from (select g::date as day
          from generate_series((now() at time zone :'tz')::date - 2, (now() at time zone :'tz')::date - 400, interval '-1 day') g
         where not exists (select 1 from public.miss_items i where i.space_id = :'sid' and i.member_id = :'uid'
                            and i.day = g::date and i.kind = 'donation')
         order by g desc limit 1) d
returning id as item_id, due_at as item_due \gset

-- 2. A membership whose renewal failed yesterday: past due, grace to 4 days from now, no card (so
--    the renewal engine only ever sends a renew link to this test address; nothing is charged).
insert into public.subscriptions (space_id, user_id, plan_id, status, current_period_start, current_period_end,
                                  next_charge_at, failed_attempts, grace_ends_at)
values (:'sid', :'uid', :'plan_id', 'past_due', now() - interval '31 days', now() - interval '1 day',
        date_trunc('minute', now()) + interval '4 days', 1, date_trunc('minute', now()) + interval '4 days')
returning id as sub_id, grace_ends_at as grace_end \gset

-- 3. The two requests, as request_extension records them (its checks hold: both are open, before
--    the deadline, and have no other open request).
insert into public.extension_requests (space_id, user_id, kind, miss_item_id, subscription_id, reason, deadline)
values (:'sid', :'uid', 'donation', :'item_id', null,
        'Staging proof (D-20): my salary is late this month, so I need a week more for this donation.', :'item_due'),
       (:'sid', :'uid', 'renewal', null, :'sub_id',
        'Staging proof (D-20): my card was replaced, so I need a few more days to renew.', :'grace_end');
insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
select r.space_id, r.user_id, 'extension.requested', 'extension_requests', r.id,
       jsonb_build_object('kind', r.kind, 'deadline', r.deadline, 'by', 'staging-proofs', 'staging_only', true)
  from public.extension_requests r where r.user_id = :'uid' and r.status = 'pending';
insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
values (:'sid', null, 'staging_proofs.d20_extensions', 'extension_requests', null,
        jsonb_build_object('by', 'staging-proofs', 'staging_only', true, 'member', :'uid',
                           'miss_item', :'item_id', 'subscription', :'sub_id', 'owner_push', 'not sent'));
commit;

\echo 'Admin → Extensions should now list two pending requests from this member:'
select p.first_name as member, private.extension_label(r.kind) as on_what,
       private.extension_day(r.deadline, r.user_id) as due,
       to_char(r.deadline at time zone coalesce(p.time_zone, 'Africa/Lagos'), 'YYYY-MM-DD HH24:MI') as deadline_their_clock,
       r.reason
  from public.extension_requests r join public.profiles p on p.id = r.user_id
 where r.user_id = :'uid' and r.status = 'pending'
 order by r.kind;
\echo 'NEXT: as the owner on staging-test, Admin → Extensions: approve one (pick a later date) and decline the other; then run d20-check.'
