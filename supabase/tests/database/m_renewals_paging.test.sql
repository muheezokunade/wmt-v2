-- M-renewals (Fable audit, 21 Dec): the day-before renewal reminder walks due subscriptions through AP-08's
-- checkpointed pages (private.producer_page('renewal')), not every due subscription on every hourly tick.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(4);

insert into auth.users (id, email) values ('f9100000-0000-4000-8000-0000000000e1', 'm-renewals@example.test');
insert into public.spaces (id, slug, name) values ('f9100000-0000-4000-8000-0000000000a1', 'm-renewals', 'Renewal paging, disposable');
insert into public.space_settings (space_id) values ('f9100000-0000-4000-8000-0000000000a1');
insert into public.memberships (space_id, user_id) values ('f9100000-0000-4000-8000-0000000000a1', 'f9100000-0000-4000-8000-0000000000e1');
insert into public.member_plans (id, space_id, name, amount_kobo) values ('f9100000-0000-4000-8000-0000000000b1', 'f9100000-0000-4000-8000-0000000000a1', 'Monthly', 500000);
insert into public.subscriptions (id, space_id, user_id, plan_id, status, current_period_start, current_period_end, next_charge_at) values
  ('f9100000-0000-4000-8000-0000000000f1', 'f9100000-0000-4000-8000-0000000000a1', 'f9100000-0000-4000-8000-0000000000e1',
   'f9100000-0000-4000-8000-0000000000b1', 'active', '2027-02-11 09:00+00', '2027-03-11 09:00+00', '2027-03-11 09:00+00');
-- A clean checkpoint, as on a fresh database.
delete from private.producer_progress where producer = 'renewal';
select set_config('wmt.test_now', '2027-03-10 09:10+00', true);

select is(private.renewal_reminders(), 1, 'M-renewals-1: the first tick in the hour reminds her: her renewal is tomorrow');
select is((select count(*)::int from public.notifications where user_id = 'f9100000-0000-4000-8000-0000000000e1' and title = 'Your membership is due on Thursday 11 March'), 1,
  'M-renewals-2: one reminder is queued');
select is(private.renewal_reminders(), 0,
  'M-renewals-3: the next tick in the same hour does no work: the sweep is checkpointed, not re-read in full');
select results_eq($$ select window_start, last_space from private.producer_progress where producer = 'renewal' $$,
  $$ values ('2027-03-10 08:40+00'::timestamptz, null::uuid) $$, 'M-renewals-4: the checkpoint records this hour''s window as finished');

select * from finish();
rollback;
