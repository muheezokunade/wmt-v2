-- PAUSE-FOLLOWUPS (Reviewer's review of #650, #27, 22 Dec): a pause booked before requests can still be cancelled
-- until it starts, without touching one that came from a request; a refused request's photo can be thrown away.
-- a (e1) has a paid membership; b (e2) is another member.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(18);
create or replace function private.pause_fee_rule_from() returns date language sql immutable set search_path = '' as $r$ select date '2999-01-01' $r$;  -- PAUSE-FEE: made before the start date: a pause moves the fee date

insert into auth.users (id, email) select ('af600000-0000-4000-8000-0000000000e' || n)::uuid, 'pfu-' || n || '@example.test' from generate_series(1, 2) n;
update public.profiles set time_zone = 'UTC' where id::text like 'af600000-%';
insert into public.spaces (id, slug, name) values ('af600000-0000-4000-8000-0000000000a1', 'pause-fu', 'Pause follow-ups');
insert into public.memberships (space_id, user_id, created_at)
select 'af600000-0000-4000-8000-0000000000a1', ('af600000-0000-4000-8000-0000000000e' || n)::uuid, '2027-03-01' from generate_series(1, 2) n;
insert into public.member_plans (id, space_id, name, amount_kobo) values ('af600000-0000-4000-8000-0000000000b1', 'af600000-0000-4000-8000-0000000000a1', 'Monthly', 500000);
insert into public.subscriptions (space_id, user_id, plan_id, status, current_period_start, current_period_end, next_charge_at) values
  ('af600000-0000-4000-8000-0000000000a1', 'af600000-0000-4000-8000-0000000000e1', 'af600000-0000-4000-8000-0000000000b1', 'active', '2027-03-01', '2027-04-01', '2027-04-01');
-- c1 booked for later, c2 running, c3 from an approved request.
insert into public.pauses (id, space_id, user_id, start_day, end_day)
select ('af600000-0000-4000-8000-0000000000c' || n)::uuid, 'af600000-0000-4000-8000-0000000000a1', 'af600000-0000-4000-8000-0000000000e1', d, d + 6
  from (values (1, '2027-03-20'::date), (2, '2027-03-08'), (3, '2027-04-01')) v (n, d);
insert into public.pause_requests (space_id, user_id, start_day, end_day, all_actions, reason, status, effective_from, pause_id) values
  ('af600000-0000-4000-8000-0000000000a1', 'af600000-0000-4000-8000-0000000000e1', '2027-04-01', '2027-04-07', true, 'Travelling for a family emergency.', 'approved', '2027-04-01', 'af600000-0000-4000-8000-0000000000c3');
insert into public.files (id, space_id, owner_id, kind, r2_key, mime, size_bytes)
select ('af600000-0000-4000-8000-0000000000f' || n)::uuid, 'af600000-0000-4000-8000-0000000000a1', 'af600000-0000-4000-8000-0000000000e1', 'pause_photo', 'pause-fu/' || n, 'image/png', 10
  from generate_series(1, 2) n;
insert into public.pause_requests (space_id, user_id, start_day, end_day, all_actions, reason, photo_file_id) values
  ('af600000-0000-4000-8000-0000000000a1', 'af600000-0000-4000-8000-0000000000e1', '2027-05-01', '2027-05-02', true, 'Travelling for a family emergency.', 'af600000-0000-4000-8000-0000000000f2');

create function pg_temp.act_as(p_n int) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', 'af600000-0000-4000-8000-0000000000e' || p_n, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.charge() returns date language sql as $$
  select next_charge_at::date from public.subscriptions where user_id = 'af600000-0000-4000-8000-0000000000e1' $$;
create temp table before as select pg_temp.charge() as d;
select set_config('wmt.test_now', '2027-03-10 09:00+00', true);

select pg_temp.act_as(2);
select throws_ok($$ select public.cancel_booked_pause('af600000-0000-4000-8000-0000000000c1') $$, 'P0002', 'not_found', 'PAUSE-FOLLOWUPS-1: nobody else can cancel it');
select lives_ok($$ select public.discard_pause_photo('af600000-0000-4000-8000-0000000000f1') $$, 'PAUSE-FOLLOWUPS-2: another member asking to discard her photo');
select pg_temp.act_as(1);
select is((select count(*)::int from public.files where id = 'af600000-0000-4000-8000-0000000000f1' and removed_at is null), 1, 'PAUSE-FOLLOWUPS-3: changes nothing');
select throws_ok($$ select public.cancel_booked_pause('af600000-0000-4000-8000-0000000000c2') $$, 'P0001', 'already_started', 'PAUSE-FOLLOWUPS-4: a running one can''t be cancelled');
select throws_ok($$ select public.cancel_booked_pause('af600000-0000-4000-8000-0000000000c3') $$, 'P0002', 'not_found', 'PAUSE-FOLLOWUPS-5: nor one from a request, this way');
select lives_ok($$ select public.cancel_booked_pause('af600000-0000-4000-8000-0000000000c1') $$, 'PAUSE-FOLLOWUPS-6: she cancels the one that hasn''t started');
select throws_ok($$ select public.cancel_booked_pause('af600000-0000-4000-8000-0000000000c1') $$, 'P0002', 'not_found', 'PAUSE-FOLLOWUPS-7: once only');
select public.discard_pause_photo('af600000-0000-4000-8000-0000000000f1');
select public.discard_pause_photo('af600000-0000-4000-8000-0000000000f2');
reset role;
select is((select string_agg(right(id::text, 2), ',' order by id) from public.pauses where user_id = 'af600000-0000-4000-8000-0000000000e1' and cancelled_at is null), 'c2,c3',
  'PAUSE-FOLLOWUPS-8: only that one is cancelled');
select is(pg_temp.charge(), (select d - 7 from before), 'PAUSE-FOLLOWUPS-9: and her next charge moves back by its 7 days, once');
select is((select count(*)::int from public.audit_log where action = 'pause.cancelled' and target_id = 'af600000-0000-4000-8000-0000000000c1'), 1, 'PAUSE-FOLLOWUPS-10: it''s in the audit log');
select results_eq($$ select id from private.files_due_for_deletion(5000) where id::text like 'af600000-%' $$, $$ values ('af600000-0000-4000-8000-0000000000f1'::uuid) $$,
  'PAUSE-FOLLOWUPS-11: the photo no request uses is due for deletion; the one in use is kept');
select ok(not has_function_privilege('anon', 'public.cancel_booked_pause(uuid)', 'execute') and not has_function_privilege('anon', 'public.discard_pause_photo(uuid)', 'execute'),
  'PAUSE-FOLLOWUPS-12: nobody signed out can call either');

-- PAUSE-OVERDUE. e3 is an admin; e1 and e2 share a family.
insert into auth.users (id, email) values ('af600000-0000-4000-8000-0000000000e3', 'pfu-3@example.test');
insert into public.memberships (space_id, user_id, role) values ('af600000-0000-4000-8000-0000000000a1', 'af600000-0000-4000-8000-0000000000e3', 'admin');
create function pg_temp.overdue() returns text language sql as $$
  select string_agg((r ->> 'status') || ' ' || (r ->> 'overdue'), '; ' order by r ->> 'status')
    from jsonb_array_elements(public.pause_requests_for_admin('af600000-0000-4000-8000-0000000000a1')) r $$;
create function pg_temp.admin_sees() returns text language plpgsql as $$
declare v text; begin perform pg_temp.act_as(3); v := pg_temp.overdue(); reset role; return v; end $$;

select is(pg_temp.admin_sees(), 'approved []; waiting []', 'PAUSE-OVERDUE-1: nothing owed, nothing shown');
insert into public.miss_items (space_id, owner_id, member_id, day, kind, due_at, min_seconds) values
  ('af600000-0000-4000-8000-0000000000a1', 'af600000-0000-4000-8000-0000000000e1', 'af600000-0000-4000-8000-0000000000e1', '2027-03-10', 'reflection_note', '2027-03-11 08:00+00', 300);
select is(pg_temp.admin_sees(), 'approved []; waiting []', 'PAUSE-OVERDUE-2: nor something that isn''t due yet');
update public.miss_items set due_at = '2027-03-10 08:00+00' where owner_id = 'af600000-0000-4000-8000-0000000000e1';
select is(pg_temp.admin_sees(), 'approved []; waiting ["missed_day"]', 'PAUSE-OVERDUE-3: a missed-day item past its time, on the request that waits only');
update public.subscriptions set status = 'past_due', grace_ends_at = '2027-03-09 08:00+00' where user_id = 'af600000-0000-4000-8000-0000000000e1';
select is(pg_temp.admin_sees(), 'approved []; waiting ["missed_day", "fee"]', 'PAUSE-OVERDUE-4: and an unpaid fee');
select pg_temp.act_as(2);
select throws_ok($$ select pg_temp.overdue() $$, '42501', 'not_allowed', 'PAUSE-OVERDUE-5: another member can''t see any of it');
select is((select count(*)::int from jsonb_object_keys(coalesce(public.my_pause_requests('af600000-0000-4000-8000-0000000000a1') -> 0, '{}')) k where k = 'overdue'), 0,
  'PAUSE-OVERDUE-6: it isn''t in what a member reads');
reset role;

select * from finish();
rollback;
