-- UNIQUE-NAMES (#27, Reviewer 23 Dec): no two accounts have the same name; names already shared, and names the move
-- brings, stay as they are; a deleted account's name is free again. Made-up people only.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(50);
-- The restore test runs this on a copy of a live group too: the names people there have are free for this test. Rolls back.
update public.profiles set first_name = null where first_name is not null;

insert into auth.users (id, email) values
  ('00000000-0000-0000-00a1-000000000007', 'un7@example.test'),
  ('00000000-0000-0000-00a1-000000000008', 'un8@example.test'),
  ('00000000-0000-0000-00a1-000000000009', 'un9@example.test'),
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
select is(private.name_key(E'\tTestb'), 'testb', 'a tab in front makes no difference');
select is(private.name_key(E'Testb\n'), 'testb', 'nor does a line break at the end');
select is(private.name_key(E'Aisha\t\r\nBello'), 'aisha bello', 'tabs and line breaks inside are one space');
select is(private.name_key(E'\t'), null, 'a name that is only a tab is no name');
select is(private.name_key('Sa’adah'), private.name_key('Sa''adah'), 'a curly apostrophe is the same as a straight one');
select is(private.name_key(E'Aisha\u00a0Bello'), 'aisha bello', 'a no-break space is a space');
select is(private.name_key(E'Fa\u0304tima'), private.name_key(E'F\u0101tima'), 'ā typed in two parts is the same as in one');
select is((select count(*)::int from (values ('İ́brahim'), ('ǅemal'), ('ﬁrdaus'), ('Ⅻ')) v(n)
            where private.name_key(private.name_key(n)) is distinct from private.name_key(n)), 0,
  'every key is its own key, so the table check never refuses one');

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
-- Where the service key has no grant on profiles (staging and production: automatic API access is off) it can't write
-- a name at all; where it has one, it is refused a taken name. Either way it never gets it.
create function pg_temp.service_rename() returns text language plpgsql as $$
begin
  perform pg_temp.rename('00000000-0000-0000-00a1-000000000004', 'Aisha');
  return 'saved';
exception when others then
  return sqlstate;
end $$;
select ok(pg_temp.service_rename() in ('23505', '42501'), 'the service key never gets a taken name');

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

-- 10. A name with a tab or line break at either end, through the API and over a direct connection (the move).
select pg_temp.as_member('00000000-0000-0000-00a1-000000000006');
select lives_ok($$ select pg_temp.rename('00000000-0000-0000-00a1-000000000006', E'\tTestb') $$, 'a name with a tab in front can be saved');
select pg_temp.direct();
select is(pg_temp.holder('testb'), '00000000-0000-0000-00a1-000000000006'::uuid, 'and is held under its plain key');
select pg_temp.as_member('00000000-0000-0000-00a1-000000000007');
select throws_ok($$ select pg_temp.rename('00000000-0000-0000-00a1-000000000007', E'Testb\n') $$, '23505', 'name_taken', 'the same name with a line break at the end is taken');
select pg_temp.direct();
select lives_ok($$ select pg_temp.rename('00000000-0000-0000-00a1-000000000007', E'testb\r\n') $$, 'the move keeps a name with a line break, taken or not');

-- 11. A profile saved with its name already set.
select pg_temp.direct();
insert into auth.users (id, email) values ('00000000-0000-0000-00a1-00000000000a', 'un10@example.test');
delete from public.profiles where id = '00000000-0000-0000-00a1-00000000000a';
select lives_ok($$ insert into public.profiles (id, first_name) values ('00000000-0000-0000-00a1-00000000000a', 'Rukayyah') $$,
  'a profile can be saved with its name already set');
select is(pg_temp.holder('rukayyah'), '00000000-0000-0000-00a1-00000000000a'::uuid, 'and it holds that name');

-- 12. A shared name passes to the oldest other account that still has it: by a new name, a cleared name, a deletion.
-- 7, 8 and 9 all have "Kareem", oldest first; the direct connection keeps it for 8 and 9, as for names already shared.
select pg_temp.direct();
update public.profiles set created_at = now() - interval '3 days' where id = '00000000-0000-0000-00a1-000000000007';
update public.profiles set created_at = now() - interval '2 days' where id = '00000000-0000-0000-00a1-000000000008';
update public.profiles set created_at = now() - interval '1 day' where id = '00000000-0000-0000-00a1-000000000009';
select pg_temp.rename('00000000-0000-0000-00a1-000000000007', 'Kareem');
select pg_temp.rename('00000000-0000-0000-00a1-000000000008', 'kareem');
select pg_temp.rename('00000000-0000-0000-00a1-000000000009', 'KAREEM');
select is(pg_temp.holder('kareem'), '00000000-0000-0000-00a1-000000000007'::uuid, 'the first to have it holds it');
select pg_temp.as_member('00000000-0000-0000-00a1-000000000007');
select pg_temp.rename('00000000-0000-0000-00a1-000000000007', 'Kareem Ade');
select pg_temp.direct();
select is(pg_temp.holder('kareem'), '00000000-0000-0000-00a1-000000000008'::uuid, 'a new name passes it to the next oldest who has it');
select pg_temp.as_member('00000000-0000-0000-00a1-000000000006');
select throws_ok($$ select pg_temp.rename('00000000-0000-0000-00a1-000000000006', 'Kareem') $$, '23505', 'name_taken', 'so someone new still cannot take it');
select pg_temp.direct();
select pg_temp.rename('00000000-0000-0000-00a1-000000000008', null);
select is(pg_temp.holder('kareem'), '00000000-0000-0000-00a1-000000000009'::uuid, 'a cleared name passes it on too');
delete from auth.users where id = '00000000-0000-0000-00a1-000000000009';
select is(pg_temp.holder('kareem'), null, 'and when the last one who has it is deleted, it is free');
select pg_temp.as_member('00000000-0000-0000-00a1-000000000006');
select lives_ok($$ select pg_temp.rename('00000000-0000-0000-00a1-000000000006', 'Kareem') $$, 'only then can someone new take it');
select pg_temp.direct();

-- 13. A name nobody holds, but someone has, is still taken through the API (a hand-over can pass over someone being
-- saved at that moment). Made here by taking the holder's row away directly.
select pg_temp.direct();
select pg_temp.rename('00000000-0000-0000-00a1-000000000008', 'Musa');
delete from private.profile_names where key = 'musa';
select pg_temp.as_member('00000000-0000-0000-00a1-000000000007');
select throws_ok($$ select pg_temp.rename('00000000-0000-0000-00a1-000000000007', 'MUSA') $$, '23505', 'name_taken', 'a name someone has is taken even if nobody holds it');
select pg_temp.direct();
select pg_temp.rename('00000000-0000-0000-00a1-000000000008', 'kareem');

-- A deletion passes it on to a moved member who kept it.
select pg_temp.direct();
select pg_temp.rename('00000000-0000-0000-00a1-000000000008', 'kareem');
select is(pg_temp.holder('kareem'), '00000000-0000-0000-00a1-000000000006'::uuid, 'a moved member keeps a taken name without holding it');
delete from auth.users where id = '00000000-0000-0000-00a1-000000000006';
select is(pg_temp.holder('kareem'), '00000000-0000-0000-00a1-000000000008'::uuid, 'and gets it when the holder''s account is deleted');

select * from finish();
rollback;
