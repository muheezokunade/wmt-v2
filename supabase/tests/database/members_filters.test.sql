-- MEMBERS-FILTERS (897600): admin_members says who is on a full pause (and to when), who has nothing to tick today (and why, where admins may know it), and,
-- for the owner's Members screen only, each member's WhatsApp number, with one log line per read. Made-up people; rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(24);

create function pg_temp.u(p text) returns uuid language sql as $$ select ('89760000-0000-4000-8000-0000000000' || p)::uuid $$;
create function pg_temp.as_user(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.row_of(p_list jsonb, p text) returns jsonb language sql as $$
  select e from jsonb_array_elements(p_list) e where e ->> 'user_id' = pg_temp.u(p)::text $$;

-- The owner (01), an admin (02); members 11 (an action today, confirmed number), 12 (full pause, Join form number),
-- 13 (no goals, moved number), 14 (left the group), 15 (their action starts in 3 days), 16 (their only action set aside
-- by their own excused days), 17 (their only action in a partial pause), 18 (their first day is in 2 days).
insert into auth.users (id, email) select pg_temp.u(x), 'mf-' || x || '@example.test' from unnest(array['01','02','11','12','13','14','15','16','17','18']) x;
update public.profiles set first_name = 'Made-up' where id in (select pg_temp.u(x) from unnest(array['01','02','11','12','13','14','15','16','17','18']) x);
update public.profiles set gender = 'sister' where id = pg_temp.u('16');
insert into public.spaces (id, slug, name) values ('89760000-0000-4000-8000-0000000000a0', 'mf-space', 'Made-up group');
insert into public.space_settings (space_id) values ('89760000-0000-4000-8000-0000000000a0');
insert into public.memberships (space_id, user_id, role, status)
select '89760000-0000-4000-8000-0000000000a0', pg_temp.u(x), (case x when '01' then 'owner' when '02' then 'admin' else 'member' end)::public.space_role,
       case x when '14' then 'left' else 'active' end
  from unnest(array['01','02','11','12','13','14','15','16','17','18']) x;

create temp table today_of as select x as who, private.member_date('89760000-0000-4000-8000-0000000000a0', pg_temp.u(x)) as d
  from unnest(array['11','12','13','14','15','16','17','18']) x;
grant select on today_of to authenticated;
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit)
select ('89760000-0000-4000-8000-0000000001' || x)::uuid, '89760000-0000-4000-8000-0000000000a0', pg_temp.u(x),
       date_trunc('month', (select d from today_of where who = x))::date, 'faith', 'Made-up goal', 30, 'days'
  from unnest(array['11','15','16','17','18']) x;
insert into public.tasks (id, space_id, owner_id, goal_id, title, schedule, anchor, effective_from, excused)
select ('89760000-0000-4000-8000-0000000002' || x)::uuid, '89760000-0000-4000-8000-0000000000a0', pg_temp.u(x),
       ('89760000-0000-4000-8000-0000000001' || x)::uuid, 'Made-up action', 'daily', 'morning',
       (select d from today_of where who = x) + case x when '15' then 3 else -30 end, x = '16'
  from unnest(array['11','15','16','17','18']) x;
insert into public.excused_periods (user_id, starts_on, ends_on)
values (pg_temp.u('16'), (select d from today_of where who = '16') - 1, (select d from today_of where who = '16') + 4);
insert into public.pause_requests (space_id, user_id, start_day, end_day, all_actions, task_ids, series_ids, reason, status, effective_from)
select '89760000-0000-4000-8000-0000000000a0', pg_temp.u('17'), (select d from today_of where who = '17') - 1, (select d from today_of where who = '17') + 3,
       false, array[t.id], array[t.series_id], 'A made-up reason that is long enough.', 'approved', (select d from today_of where who = '17') - 1
  from public.tasks t where t.owner_id = pg_temp.u('17');
insert into private.rules_first (space_id, user_id, since, first_day, counts_from)
values ('89760000-0000-4000-8000-0000000000a0', pg_temp.u('18'), (select d from today_of where who = '18') - 1,
        (select d from today_of where who = '18') + 2, (select d from today_of where who = '18') + 2);
insert into public.pauses (space_id, user_id, start_day, end_day)
values ('89760000-0000-4000-8000-0000000000a0', pg_temp.u('12'),
        private.member_date('89760000-0000-4000-8000-0000000000a0', pg_temp.u('12')) - 2,
        private.member_date('89760000-0000-4000-8000-0000000000a0', pg_temp.u('12')) + 5);
insert into public.whatsapp_contacts (user_id, phone, verified_at) values (pg_temp.u('11'), '+2348000000011', now());
insert into public.website_registrations (space_id, season, first_name, email, whatsapp, focus)
values ('89760000-0000-4000-8000-0000000000a0', 'mf-season', 'Made-up', 'MF-12@example.test', '0802 000 0012', '{faith}');
insert into private.moved_whatsapp (user_id, phone, source) values (pg_temp.u('13'), '+2348000000013', 'old_app_profile_phone');

-- 1. Paused, to when; nothing today.
select pg_temp.as_user(pg_temp.u('02'));
create temp table admin_list as select public.admin_members('89760000-0000-4000-8000-0000000000a0') as l;
select is((pg_temp.row_of((select l from admin_list), '12') ->> 'paused_until')::date,
          (select d + 5 from today_of where who = '12'), 'paused: the last day of today''s pause');
select is(pg_temp.row_of((select l from admin_list), '13') ->> 'paused_until', null, 'not paused: no day');
select is(pg_temp.row_of((select l from admin_list), '11') -> 'nothing_to_tick', 'null'::jsonb, 'an action to tick today: not in "Nothing to tick"');
select is(pg_temp.row_of((select l from admin_list), '13') -> 'nothing_to_tick', '{"why": "no_goals"}'::jsonb, 'no goals: "No goals yet"');
select is(pg_temp.row_of((select l from admin_list), '15') -> 'nothing_to_tick',
          jsonb_build_object('why', 'starts', 'on', (select d + 3 from today_of where who = '15')), 'an action that starts later: "Starts …" with its day');
select is(pg_temp.row_of((select l from admin_list), '18') -> 'nothing_to_tick',
          jsonb_build_object('why', 'starts', 'on', (select d + 2 from today_of where who = '18')), 'a first day still to come: "Starts …" with that day');
select is(pg_temp.row_of((select l from admin_list), '17') -> 'nothing_to_tick', '{"why": "paused"}'::jsonb, 'every action in a partial pause: "All actions paused"');
select is(pg_temp.row_of((select l from admin_list), '16') -> 'nothing_to_tick', 'null'::jsonb, 'set aside by their own excused days: not in the list');
select is(pg_temp.row_of((select l from admin_list), '12') -> 'nothing_to_tick', 'null'::jsonb, 'on a full pause: under Paused, not here');
select is(pg_temp.row_of((select l from admin_list), '14') -> 'nothing_to_tick', 'null'::jsonb, 'someone who left isn''t');
select ok(pg_temp.row_of((select l from admin_list), '16')::text !~* 'excus', 'nothing in the excused member''s row hints at it');
select ok(not exists (select 1 from admin_list, jsonb_array_elements(l) e where e::text ~* 'excus'), 'no row says excused');

-- 2. An admin never gets numbers, even asking for them; nor is anything logged.
select is((select count(*)::int from admin_list, jsonb_array_elements(l) e where e ->> 'whatsapp' is not null), 0, 'admin: no numbers');
select is((select count(*)::int from jsonb_array_elements(public.admin_members('89760000-0000-4000-8000-0000000000a0', true)) e where e ->> 'whatsapp' is not null), 0, 'admin: none when asking either');
reset role;
select is((select count(*)::int from public.audit_log where space_id = '89760000-0000-4000-8000-0000000000a0' and action = 'members.whatsapp_listed'), 0, 'admin: nothing logged');

-- 3. The owner: numbers only when the screen asks, in member_whatsapp's order, and one log line each time.
select pg_temp.as_user(pg_temp.u('01'));
select is((select count(*)::int from jsonb_array_elements(public.admin_members('89760000-0000-4000-8000-0000000000a0')) e where e ->> 'whatsapp' is not null), 0, 'owner, not asking: no numbers');
create temp table owner_list as select public.admin_members('89760000-0000-4000-8000-0000000000a0', true) as l;
select is(pg_temp.row_of((select l from owner_list), '11') ->> 'whatsapp', '+2348000000011', 'the confirmed number');
select is(pg_temp.row_of((select l from owner_list), '12') ->> 'whatsapp', '+2348020000012', 'the Join form''s, by email in any case');
select is(pg_temp.row_of((select l from owner_list), '13') ->> 'whatsapp', '+2348000000013', 'the moved one');
select is(pg_temp.row_of((select l from owner_list), '02') ->> 'whatsapp', null, 'none: null');
select lives_ok($$ select public.admin_members('89760000-0000-4000-8000-0000000000a0', true) $$, 'read again');
reset role;
select is((select count(*)::int from public.audit_log where space_id = '89760000-0000-4000-8000-0000000000a0' and action = 'members.whatsapp_listed'), 2, 'one log line per read with numbers');
select is((select details from public.audit_log where space_id = '89760000-0000-4000-8000-0000000000a0' and action = 'members.whatsapp_listed' limit 1),
          '{"with_number": 3}'::jsonb, 'how many had one, never a number');

-- 4. A member can't call it.
select pg_temp.as_user(pg_temp.u('13'));
select throws_ok($$ select public.admin_members('89760000-0000-4000-8000-0000000000a0', true) $$, '42501', null, 'a member can''t read the list');
reset role;

select * from finish();
rollback;
