-- COACH-BUTTON-OFF: a member turns the coach's button off for themselves. On by default, only their own row, in their own
-- download, and nothing about their chats or agreement changes. Made-up people only; rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(11);

create function pg_temp.u(p text) returns uuid language sql as $$ select ('c0b70000-0000-4000-8000-0000000000' || p)::uuid $$;
insert into auth.users (id, email) select pg_temp.u(x), 'button-' || x || '@example.test' from unnest(array['e1', 'e2', 'e3']) x;
insert into public.spaces (id, slug, name) values (pg_temp.u('a1'), 'button-one', 'One');
insert into public.space_settings (space_id) values (pg_temp.u('a1'));
insert into public.memberships (space_id, user_id, role) values
  (pg_temp.u('a1'), pg_temp.u('e1'), 'member'), (pg_temp.u('a1'), pg_temp.u('e2'), 'member'), (pg_temp.u('a1'), pg_temp.u('e3'), 'owner');
insert into public.coach_consents (user_id, version, adult) values (pg_temp.u('e1'), '2026-12-28', true);
insert into public.coach_sessions (id, space_id, user_id, month) values (pg_temp.u('c1'), pg_temp.u('a1'), pg_temp.u('e1'), date_trunc('month', now())::date);
create function pg_temp.act_as(p text) returns void language plpgsql as $$ begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(p), 'role', 'authenticated')::text, true); execute 'set local role authenticated'; end $$;

select is((select array_agg(distinct coach_button_hidden) from public.profiles where id in (pg_temp.u('e1'), pg_temp.u('e2'), pg_temp.u('e3'))), array[false], 'the button is on for everyone to begin with');

select pg_temp.act_as('e1');
select lives_ok($$ update public.profiles set coach_button_hidden = true where id = pg_temp.u('e1') $$, 'a member turns it off');
select is((select coach_button_hidden from public.profiles where id = pg_temp.u('e1')), true, 'and reads their own answer back');
update public.profiles set coach_button_hidden = true where id = pg_temp.u('e2');
select is((select count(*)::int from public.profiles where id <> pg_temp.u('e1')), 0, 'they can''t read anybody else''s');
select is((select public.export_my_data()::text ~ '"coach_button_hidden": ?true'), true, 'Download my data has it');
reset role;
select is((select coach_button_hidden from public.profiles where id = pg_temp.u('e2')), false, 'nor change it');
select is((select count(*)::int from public.coach_sessions where user_id = pg_temp.u('e1')) + (select count(*)::int from public.coach_consents where user_id = pg_temp.u('e1') and stopped_at is null), 2, 'their chat and their agreement stay');

select pg_temp.act_as('e3');
select is((select count(*)::int from public.profiles where coach_button_hidden), 0, 'the owner can''t see who turned it off');
reset role;

set local role anon;
select throws_ok($$ select coach_button_hidden from public.profiles $$, '42501', null, 'nobody signed out reads it');
select throws_ok($$ update public.profiles set coach_button_hidden = true $$, '42501', null, 'or changes it');
reset role;

select pg_temp.act_as('e1');
update public.profiles set coach_button_hidden = false where id = pg_temp.u('e1');
select is((select coach_button_hidden from public.profiles where id = pg_temp.u('e1')), false, 'and turns it on again');
reset role;

select * from finish();
rollback;
