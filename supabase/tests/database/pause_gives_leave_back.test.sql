-- M-57: a pause gives back the leave booked inside it, and leave can't be booked inside a pause.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(9);

insert into auth.users (id, email) values
  ('0be10000-0000-4000-8000-0000000000a1', 'pausing@example.test'), ('0be10000-0000-4000-8000-0000000000a2', 'other@example.test');
insert into public.spaces (id, slug, name) values ('0be10000-0000-4000-8000-0000000000b1', 'pause-leave', 'Pause and leave');
insert into public.space_settings (space_id) values ('0be10000-0000-4000-8000-0000000000b1') on conflict do nothing;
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
select lives_ok($$ insert into public.leave_days (space_id, user_id, day)
  select '0be10000-0000-4000-8000-0000000000b1', '0be10000-0000-4000-8000-0000000000a1', today + 4 from d $$, 'once the pause is cancelled it can');
select lives_ok($$ insert into public.leave_days (space_id, user_id, day)
  select '0be10000-0000-4000-8000-0000000000b1', '0be10000-0000-4000-8000-0000000000a1', today + 3 from d $$, 'and so can the day that was given back');
select ok(not has_function_privilege('authenticated', 'private.pause_gives_leave_back()', 'execute')
      and not has_function_privilege('authenticated', 'private.leave_outside_pause()', 'execute'), 'members can''t call them');
select * from finish();
rollback;
