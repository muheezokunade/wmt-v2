-- D-20 (Builder (Claude 3), #27, 12 Dec), read-only: after the owner decided d20-extensions' two
-- requests, shows what each decision did (tracker Done when: "Approved: the deadline moves, so it
-- isn't a miss and ticking isn't blocked; declined or no answer: the original deadline stands").
-- For each request: the item's deadline now, and whether it would block ticking a minute after the
-- ORIGINAL deadline (private.overdue_items, which ticking and the day engine use). Changes nothing.
--   psql -v first_name=<who> -f ...
\set ON_ERROR_STOP on
begin;
\ir pick-member.sql

create temp table decided on commit drop as
select r.id, r.kind, r.status, r.deadline, r.new_due_at, r.note,
       case r.kind when 'donation' then (select i.due_at from public.miss_items i where i.id = r.miss_item_id)
            else (select case when s.status in ('past_due', 'blocked') then s.grace_ends_at else s.next_charge_at end
                    from public.subscriptions s where s.id = r.subscription_id) end as deadline_now,
       case r.kind when 'renewal' then (select s.status::text from public.subscriptions s where s.id = r.subscription_id) end as membership,
       exists (select 1 from private.overdue_items(r.space_id, r.user_id, r.deadline + interval '1 minute') o
                where o.id = coalesce(r.miss_item_id, r.subscription_id)) as blocks_after_old_deadline
  from public.extension_requests r join target t on t.user_id = r.user_id and t.space_id = r.space_id
 where r.reason like 'Staging proof (D-20):%'
   and r.created_at = (select max(r2.created_at) from public.extension_requests r2
                        where r2.user_id = r.user_id and r2.kind = r.kind and r2.reason like 'Staging proof (D-20):%');

select count(*) = 0 as none_found from decided \gset
\if :none_found
  do $$ begin raise exception 'No D-20 proof requests for that member: run d20-extensions first.'; end $$;
\endif

create temp table verdict on commit drop as
select d.*,
       case d.status
         when 'approved' then d.deadline_now = d.new_due_at and not d.blocks_after_old_deadline
                              and (d.kind = 'donation' or d.membership = 'active')
         when 'declined' then d.deadline_now = d.deadline and d.blocks_after_old_deadline
         when 'expired'  then d.deadline_now = d.deadline and d.blocks_after_old_deadline
       end as ok
  from decided d;

\echo 'D-20 requests and what each decision did (times on the member''s clock):'
select private.extension_label(v.kind) as on_what, v.status,
       to_char(v.deadline at time zone p.tz, 'Dy DD Mon HH24:MI') as asked_before,
       to_char(v.new_due_at at time zone p.tz, 'Dy DD Mon HH24:MI') as approved_to,
       to_char(v.deadline_now at time zone p.tz, 'Dy DD Mon HH24:MI') as deadline_now,
       v.membership,
       case when v.blocks_after_old_deadline then 'yes (unless paid by then)' else 'no' end as blocks_ticking_after_old_deadline,
       coalesce(v.ok::text, 'waiting for the owner') as ok
  from verdict v, (select private.member_time_zone(space_id, user_id) as tz from target) p
 order by v.kind;

select count(*) filter (where status = 'pending') > 0 as waiting,
       count(*) filter (where ok is false) > 0 as wrong
  from verdict \gset
\if :wrong
  \echo 'WRONG: a decision did not do what D-20 says (see the rows above).'
  do $$ begin raise exception 'D-20 check failed'; end $$;
\elif :waiting
  \echo 'WAITING: the owner has not decided every request yet (Admin → Extensions).'
\else
  \echo 'DONE: approved requests moved the deadline and do not block ticking; declined ones kept theirs.'
\endif
rollback;
