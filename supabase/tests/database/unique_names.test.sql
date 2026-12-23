-- UNIQUE-NAMES (#27, Reviewer 23 Dec): no two accounts have the same name; names already shared, and names the move
-- brings, stay as they are; a deleted account's name is free again. Made-up people only.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(27);

insert into auth.users (id, email) values
  ('00000000-0000-0000-00a1-000000000001', 'un1@example.test'),
  ('00000000-0000-0000-00a1-000000000002', 'un2@example.test'),
  ('00000000-0000-0000-00a1-000000000003', 'un3@example.test'),
  ('00000000-0000-0000-00a1-000000000004', 'un4@example.test'),
  ('00000000-0000-0000-00a1-000000000005', 'un5@example.test'),
  ('00000000-0000-0000-00a1-000000000006', 'un6@example.test');
-- The sign-up trigger makes each profile; make sure they're there either way.
insert into public.profiles (id) select id from auth.users where email like 'un_@example.test' on conflict (id) do nothing;

-- As a member, through the API: the claims are set, as PostgREST sets them.
create function pg_temp.as_member(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
-- Back to a direct connection (the move, the SQL editor): no claims.
create function pg_temp.direct() returns void language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
end $$;
create function pg_temp.rename(p_user uuid, p_name text) returns void language sql as $$
  update public.profiles set first_name = p_name where id = p_user
$$;
create function pg_temp.holder(p_key text) returns uuid language sql as $$
  select user_id from private.profile_names where key = p_key
$$;

-- What makes two names the same.
select is(private.name_key('  Aisha   Bello '), 'aisha bello', 'capitals, end spaces and double spaces make no difference');
select is(private.name_key('   '), null, 'a blank name is no name');

-- 1. A member takes a free name.
select pg_temp.as_member('00000000-0000-0000-00a1-000000000001');
select lives_ok($$ select pg_temp.rename('00000000-0000-0000-00a1-000000000001', 'Aisha') $$, 'a member can take a free name');

-- 2. Another member can't take it, whatever the capitals and spaces.
select pg_temp.as_member('00000000-0000-0000-00a1-000000000002');
select throws_ok($$ select pg_temp.rename('00000000-0000-0000-00a1-000000000002', 'Aisha') $$, '23505', 'name_taken', 'the same name is refused');
select throws_ok($$ select pg_temp.rename('00000000-0000-0000-00a1-000000000002', '  AISHA ') $$, '23505', 'name_taken', 'other capitals and spaces are refused too');
select is((select first_name from public.profiles where id = '00000000-0000-0000-00a1-000000000002'), null, 'the refused name was not saved');
select lives_ok($$ select pg_temp.rename('00000000-0000-0000-00a1-000000000002', 'Aisha  Bello') $$, 'adding a surname makes it free');
select pg_temp.as_member('00000000-0000-0000-00a1-000000000003');
select throws_ok($$ select pg_temp.rename('00000000-0000-0000-00a1-000000000003', 'aisha bello') $$, '23505', 'name_taken', 'a double space is the same as one');

-- The refusal names nobody.
select pg_temp.as_member('00000000-0000-0000-00a1-000000000003');
create function pg_temp.refusal() returns text language plpgsql as $$
declare v_message text; v_hint text; v_detail text;
begin
  perform pg_temp.rename('00000000-0000-0000-00a1-000000000003', 'AISHA');
  return 'no refusal';
exception when unique_violation then
  get stacked diagnostics v_message = message_text, v_hint = pg_exception_hint, v_detail = pg_exception_detail;
  return v_message || ' | ' || v_hint || ' | ' || v_detail;
end $$;
select is(pg_temp.refusal(), 'name_taken | That name is taken. Please choose another, for example by adding your surname. | ',
  'the refusal says the name is taken and nothing about who has it');

-- 3. Changing only the capitals of your own name is fine, and so is saving it unchanged.
select pg_temp.as_member('00000000-0000-0000-00a1-000000000001');
select lives_ok($$ select pg_temp.rename('00000000-0000-0000-00a1-000000000001', 'AISHA ') $$, 'a member can change only the capitals of their own name');
select lives_ok($$ select pg_temp.rename('00000000-0000-0000-00a1-000000000001', 'AISHA ') $$, 'saving the same name again is fine');

-- Members can't see or change who holds which name.
select throws_ok($$ select count(*) from private.profile_names $$, '42501', null, 'members cannot read the names table');
select throws_ok($$ delete from private.profile_names $$, '42501', null, 'members cannot clear the names table');

-- 4. Changing to another name frees the old one.
select lives_ok($$ select pg_temp.rename('00000000-0000-0000-00a1-000000000001', 'Aisha Musa') $$, 'a member can change to a new name');
select pg_temp.as_member('00000000-0000-0000-00a1-000000000003');
select lives_ok($$ select pg_temp.rename('00000000-0000-0000-00a1-000000000003', 'Aisha') $$, 'the old name is free again');

-- 5. A Worker with the service key goes through the API too, and is refused a taken name.
select pg_temp.direct();
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;
select throws_ok($$ select pg_temp.rename('00000000-0000-0000-00a1-000000000004', 'Aisha') $$, '23505', 'name_taken', 'the service key is refused a taken name');

-- 6. The move, over a direct connection: a taken name is kept, and nothing fails. Claims left over from earlier in
-- the session don't make it an API request; only the API's roles do.
select pg_temp.direct();
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-00a1-000000000002","role":"authenticated"}', true);
select lives_ok($$ select pg_temp.rename('00000000-0000-0000-00a1-000000000004', 'aisha') $$, 'the move never stops on a taken name');
select is((select first_name from public.profiles where id = '00000000-0000-0000-00a1-000000000004'), 'aisha', 'the moved member keeps their name');
select is(pg_temp.holder('aisha'), '00000000-0000-0000-00a1-000000000003'::uuid, 'the name stays with the member who had it first');
select lives_ok($$ select pg_temp.rename('00000000-0000-0000-00a1-000000000005', 'Zainab') $$, 'the move gives a free name as usual');
select is(pg_temp.holder('zainab'), '00000000-0000-0000-00a1-000000000005'::uuid, 'and that member then holds it');

-- 7. A shared name stays shared until its owner changes it, then the new one must be free.
select pg_temp.as_member('00000000-0000-0000-00a1-000000000004');
select lives_ok($$ select pg_temp.rename('00000000-0000-0000-00a1-000000000004', 'AISHA') $$, 'someone with a shared name can still change only its capitals');
select throws_ok($$ select pg_temp.rename('00000000-0000-0000-00a1-000000000004', 'zainab') $$, '23505', 'name_taken', 'but a new name must be free');
select lives_ok($$ select pg_temp.rename('00000000-0000-0000-00a1-000000000004', 'Aisha Okafor') $$, 'and a free new name is fine');

-- 8. A deleted account's name is free again.
select pg_temp.direct();
delete from auth.users where id = '00000000-0000-0000-00a1-000000000005';
select is(pg_temp.holder('zainab'), null, 'a deleted account lets go of its name');
select pg_temp.as_member('00000000-0000-0000-00a1-000000000006');
select lives_ok($$ select pg_temp.rename('00000000-0000-0000-00a1-000000000006', 'Zainab') $$, 'and someone else can take it');

-- 9. Clearing a name lets go of it too.
select pg_temp.direct();
select pg_temp.rename('00000000-0000-0000-00a1-000000000006', null);
select is(pg_temp.holder('zainab'), null, 'a cleared name is free');

select * from finish();
rollback;
