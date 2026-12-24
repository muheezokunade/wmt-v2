-- M-57: a pause gives back the leave booked inside it, and leave can't be booked inside a pause.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(16);

insert into auth.users (id, email) values
  ('0be10000-0000-4000-8000-0000000000a1', 'pausing@example.test'), ('0be10000-0000-4000-8000-0000000000a2', 'other@example.test');
insert into public.spaces (id, slug, name) values ('0be10000-0000-4000-8000-0000000000b1', 'pause-leave', 'Pause and leave');
insert into public.space_settings (space_id) values ('0be10000-0000-4000-8000-0000000000b1') on conflict do nothing;
update public.space_settings set leave_credits_per_month = 4, leave_credits_max = 8 where space_id = '0be10000-0000-4000-8000-0000000000b1';
insert into public.memberships (space_id, user_id) values
  ('0be10000-0000-4000-8000-0000000000b1', '0be10000-0000-4000-8000-0000000000a1'), ('0be10000-0000-4000-8000-0000000000b1', '0be10000-0000-4000-8000-0000000000a2');
create temp table d as select private.member_date('0be10000-0000-4000-8000-0000000000b1', '0be10000-0000-4000-8000-0000000000a1') as today;
insert into public.leave_days (space_id, user_id, day)
select '0be10000-0000-4000-8000-0000000000b1', u::uuid, today + n from d, (values
  ('0be10000-0000-4000-8000-0000000000a1', 0), ('0be10000-0000-4000-8000-0000000000a1', 3), ('0be10000-0000-4000-8000-0000000000a1', 9),
  ('0be10000-0000-4000-8000-0000000000a2', 3)) v(u, n);

insert into public.pauses (space_id, user_id, start_day, end_day)
select '0be10000-0000-4000-8000-0000000000b1', '0be10000-0000-4000-8000-0000000000a1', today, today + 5 from d;

select is((select status from public.leave_days, d where user_id = '0be10000-0000-4000-8000-0000000000a1' and day = today + 3), 'cancelled', 'leave inside the pause is given back');
select isnt((select cancelled_at from public.leave_days, d where user_id = '0be10000-0000-4000-8000-0000000000a1' and day = today + 3), null, 'with the time it was');
select is((select status from public.leave_days, d where user_id = '0be10000-0000-4000-8000-0000000000a1' and day = today), 'booked', 'today''s leave is already taken');
select is((select status from public.leave_days, d where user_id = '0be10000-0000-4000-8000-0000000000a1' and day = today + 9), 'booked', 'leave after the pause stays');
select is((select status from public.leave_days, d where user_id = '0be10000-0000-4000-8000-0000000000a2' and day = today + 3), 'booked', 'another member''s leave stays');

select throws_ok($$ insert into public.leave_days (space_id, user_id, day)
  select '0be10000-0000-4000-8000-0000000000b1', '0be10000-0000-4000-8000-0000000000a1', today + 4 from d $$, 'P0001', 'paused_day', 'leave can''t be booked inside a pause');
update public.pauses set cancelled_at = now() where user_id = '0be10000-0000-4000-8000-0000000000a1';
select is((select array_agg(day - today order by day) from public.leave_days, d where user_id = '0be10000-0000-4000-8000-0000000000a1' and status = 'booked'),
  array[0, 3, 9], 'cancelling the pause books the leave it gave back again');
select is((select count(*)::int from public.leave_days where user_id = '0be10000-0000-4000-8000-0000000000a1' and given_back_by is not null), 0, 'and forgets which pause it was');
select lives_ok($$ insert into public.leave_days (space_id, user_id, day)
  select '0be10000-0000-4000-8000-0000000000b1', '0be10000-0000-4000-8000-0000000000a1', today + 4 from d $$, 'once the pause is cancelled leave can be booked on its days');

-- A leave day they cancelled themselves never returns. The other member: leave cancelled by hand, then a pause over it, cancelled.
update public.leave_days set status = 'cancelled', cancelled_at = now() where user_id = '0be10000-0000-4000-8000-0000000000a2';
insert into public.pauses (space_id, user_id, start_day, end_day)
select '0be10000-0000-4000-8000-0000000000b1', '0be10000-0000-4000-8000-0000000000a2', today + 1, today + 5 from d;
update public.pauses set cancelled_at = now() where user_id = '0be10000-0000-4000-8000-0000000000a2';
select is((select status from public.leave_days where user_id = '0be10000-0000-4000-8000-0000000000a2'), 'cancelled', 'leave they cancelled themselves doesn''t return');

-- The allowance was used since. One leave day a month, none carried over: 10 of next month given back, 20 of it booked instead.
insert into auth.users (id, email) values ('0be10000-0000-4000-8000-0000000000a3', 'used@example.test');
insert into public.memberships (space_id, user_id) values ('0be10000-0000-4000-8000-0000000000b1', '0be10000-0000-4000-8000-0000000000a3');
update public.space_settings set leave_credits_per_month = 1, leave_credits_max = 1 where space_id = '0be10000-0000-4000-8000-0000000000b1';
create temp table n as select (date_trunc('month', today) + interval '1 month')::date as first from d;
insert into public.leave_days (space_id, user_id, day) select '0be10000-0000-4000-8000-0000000000b1', '0be10000-0000-4000-8000-0000000000a3', first + 9 from n;
insert into public.pauses (space_id, user_id, start_day, end_day) select '0be10000-0000-4000-8000-0000000000b1', '0be10000-0000-4000-8000-0000000000a3', first + 7, first + 11 from n;
insert into public.leave_days (space_id, user_id, day) select '0be10000-0000-4000-8000-0000000000b1', '0be10000-0000-4000-8000-0000000000a3', first + 19 from n;
update public.pauses set cancelled_at = now() where user_id = '0be10000-0000-4000-8000-0000000000a3';
select is((select array_agg(day - first order by day) from public.leave_days, n where user_id = '0be10000-0000-4000-8000-0000000000a3' and status = 'booked'),
  array[19], 'with the allowance used since, it isn''t booked again');
select is((select count(*)::int from public.notifications, n where user_id = '0be10000-0000-4000-8000-0000000000a3'
    and title = to_char(first + 9, 'FMDy FMDD FMMon') || ' counts again' and body like '%no leave days are left that month.'), 1, 'and they are told which day counts again');
select is((select count(*)::int from public.notifications where user_id in ('0be10000-0000-4000-8000-0000000000a1', '0be10000-0000-4000-8000-0000000000a2')), 0, 'nobody else hears anything');

-- Someone who has left gets nothing booked and hears nothing.
insert into auth.users (id, email) values ('0be10000-0000-4000-8000-0000000000a4', 'left@example.test');
insert into public.memberships (space_id, user_id) values ('0be10000-0000-4000-8000-0000000000b1', '0be10000-0000-4000-8000-0000000000a4');
insert into public.leave_days (space_id, user_id, day) select '0be10000-0000-4000-8000-0000000000b1', '0be10000-0000-4000-8000-0000000000a4', today + 3 from d;
insert into public.pauses (space_id, user_id, start_day, end_day) select '0be10000-0000-4000-8000-0000000000b1', '0be10000-0000-4000-8000-0000000000a4', today + 1, today + 5 from d;
update public.memberships set status = 'left' where user_id = '0be10000-0000-4000-8000-0000000000a4';
update public.pauses set cancelled_at = now() where user_id = '0be10000-0000-4000-8000-0000000000a4';
select is((select status from public.leave_days where user_id = '0be10000-0000-4000-8000-0000000000a4'), 'cancelled', 'someone who left gets nothing booked');
select ok((select count(*) = 0 from public.notifications where user_id = '0be10000-0000-4000-8000-0000000000a4'), 'and hears nothing');
select ok(not has_function_privilege('authenticated', 'private.pause_gives_leave_back()', 'execute')
      and not has_function_privilege('authenticated', 'private.leave_outside_pause()', 'execute')
      and not has_function_privilege('authenticated', 'private.pause_cancelled_leave_returns()', 'execute'), 'members can''t call them');
select * from finish();
rollback;
