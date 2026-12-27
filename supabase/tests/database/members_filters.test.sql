-- MEMBERS-FILTERS (897600): admin_members says who is on a full pause (and to when), who has ticked nothing yet today, and,
-- for the owner's Members screen only, each member's WhatsApp number, with one log line per read. Made-up people; rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(19);

create function pg_temp.u(p text) returns uuid language sql as $$ select ('89760000-0000-4000-8000-0000000000' || p)::uuid $$;
create function pg_temp.as_user(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.row_of(p_list jsonb, p text) returns jsonb language sql as $$
  select e from jsonb_array_elements(p_list) e where e ->> 'user_id' = pg_temp.u(p)::text $$;

-- The owner (01), an admin (02); members 11 (ticked today, confirmed number), 12 (paused, Join form number),
-- 13 (nothing today, moved number), 14 (left the group).
insert into auth.users (id, email) select pg_temp.u(x), 'mf-' || x || '@example.test' from unnest(array['01','02','11','12','13','14']) x;
update public.profiles set first_name = 'Made-up' where id in (select pg_temp.u(x) from unnest(array['01','02','11','12','13','14']) x);
insert into public.spaces (id, slug, name) values ('89760000-0000-4000-8000-0000000000a0', 'mf-space', 'Made-up group');
insert into public.space_settings (space_id) values ('89760000-0000-4000-8000-0000000000a0');
insert into public.memberships (space_id, user_id, role, status)
select '89760000-0000-4000-8000-0000000000a0', pg_temp.u(x), (case x when '01' then 'owner' when '02' then 'admin' else 'member' end)::public.space_role,
       case x when '14' then 'left' else 'active' end
  from unnest(array['01','02','11','12','13','14']) x;

insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit)
values ('89760000-0000-4000-8000-0000000000b1', '89760000-0000-4000-8000-0000000000a0', pg_temp.u('11'), date_trunc('month', current_date)::date, 'faith', 'Made-up goal', 30, 'days');
insert into public.tasks (id, space_id, owner_id, goal_id, title, schedule, anchor, effective_from)
values ('89760000-0000-4000-8000-0000000000c1', '89760000-0000-4000-8000-0000000000a0', pg_temp.u('11'), '89760000-0000-4000-8000-0000000000b1', 'Made-up action', 'daily', 'morning', current_date - 30);
insert into public.task_days (space_id, task_id, owner_id, day, done, ticked_at, mutation_id)
values ('89760000-0000-4000-8000-0000000000a0', '89760000-0000-4000-8000-0000000000c1', pg_temp.u('11'),
        private.member_date('89760000-0000-4000-8000-0000000000a0', pg_temp.u('11')), true, now(), gen_random_uuid());
insert into public.pauses (space_id, user_id, start_day, end_day)
values ('89760000-0000-4000-8000-0000000000a0', pg_temp.u('12'),
        private.member_date('89760000-0000-4000-8000-0000000000a0', pg_temp.u('12')) - 2,
        private.member_date('89760000-0000-4000-8000-0000000000a0', pg_temp.u('12')) + 5);
insert into public.whatsapp_contacts (user_id, phone, verified_at) values (pg_temp.u('11'), '+2348000000011', now());
insert into public.website_registrations (space_id, season, first_name, email, whatsapp, focus)
values ('89760000-0000-4000-8000-0000000000a0', 'mf-season', 'Made-up', 'MF-12@example.test', '0802 000 0012', '{faith}');
insert into private.moved_whatsapp (user_id, phone, source) values (pg_temp.u('13'), '+2348000000013', 'old_app_profile_phone');

-- 1. Paused, to when; nothing today.
create temp table want as select private.member_date('89760000-0000-4000-8000-0000000000a0', pg_temp.u('12')) + 5 as last_day;
grant select on want to authenticated;
select pg_temp.as_user(pg_temp.u('02'));
create temp table admin_list as select public.admin_members('89760000-0000-4000-8000-0000000000a0') as l;
select is((pg_temp.row_of((select l from admin_list), '12') ->> 'paused_until')::date,
          (select last_day from want), 'paused: the last day of today''s pause');
select is(pg_temp.row_of((select l from admin_list), '13') ->> 'paused_until', null, 'not paused: no day');
select is((pg_temp.row_of((select l from admin_list), '11') ->> 'nothing_today')::boolean, false, 'ticked today: not "nothing today"');
select is((pg_temp.row_of((select l from admin_list), '13') ->> 'nothing_today')::boolean, true, 'no tick yet today: "nothing today"');
select is((pg_temp.row_of((select l from admin_list), '12') ->> 'nothing_today')::boolean, true, 'a paused member with no tick is there too (the screen says paused)');
select is((pg_temp.row_of((select l from admin_list), '14') ->> 'nothing_today')::boolean, false, 'someone who left isn''t');
select ok(not exists (select 1 from admin_list, jsonb_array_elements(l) e where e ? 'excused' or e ? 'reason'), 'no reason in the list beyond the pause');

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
