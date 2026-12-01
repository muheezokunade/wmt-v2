-- G-10: download my data (only my own rows) and delete my account (R2 first, then the account).
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(14);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000aa11', 'you1@example.test'),
  ('00000000-0000-0000-0000-00000000aa12', 'you2@example.test');
insert into public.spaces (id, slug, name) values ('00000000-0000-0000-0000-00000000ab01', 'you-space', 'You');
insert into public.memberships (space_id, user_id) values
  ('00000000-0000-0000-0000-00000000ab01', '00000000-0000-0000-0000-00000000aa11'),
  ('00000000-0000-0000-0000-00000000ab01', '00000000-0000-0000-0000-00000000aa12');
update public.profiles set first_name = 'Amina' where id = '00000000-0000-0000-0000-00000000aa11';
insert into public.files (id, space_id, owner_id, kind, mime, size_bytes, duration_seconds) values
  ('00000000-0000-0000-0000-00000000ac01', '00000000-0000-0000-0000-00000000ab01', '00000000-0000-0000-0000-00000000aa11', 'reflection_note', 'audio/webm', 1000, 10),
  ('00000000-0000-0000-0000-00000000ac02', '00000000-0000-0000-0000-00000000ab01', '00000000-0000-0000-0000-00000000aa12', 'reflection_note', 'audio/webm', 1000, 10);

create function pg_temp.act_as(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;

-- Download my data ---------------------------------------------------------------------------
select pg_temp.act_as('00000000-0000-0000-0000-00000000aa11');
select is(public.export_my_data() -> 'profiles' -> 0 ->> 'first_name', 'Amina', 'the export holds my profile');
select is(jsonb_array_length(public.export_my_data() -> 'memberships'), 1, 'and my membership');
select is(jsonb_array_length(public.export_my_data() -> 'files'), 1, 'and my files, only mine');
select is(public.export_my_data() -> 'files' -> 0 ->> 'id', '00000000-0000-0000-0000-00000000ac01', 'the right file');
select ok(not (public.export_my_data()::text like '%you2@example%' or public.export_my_data()::text like '%00000000aa12%'),
  'nothing about another member');
reset role;

select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select throws_ok($$ select public.export_my_data() $$, '42501', null, 'anon gets no export');
reset role;

-- Delete my account ----------------------------------------------------------------------------
select pg_temp.act_as('00000000-0000-0000-0000-00000000aa11');
select lives_ok($$ select public.request_account_deletion() $$, 'a member asks to delete their account');
select throws_ok($$ select private.delete_account('00000000-0000-0000-0000-00000000aa11') $$, '42501', null,
  'members can''t run the deletion itself');
reset role;

-- Only this test's own accounts (aa11, aa12): a restored copy of staging (F-09) may hold others.
select results_eq($$ select user_id from private.accounts_due_for_deletion(500)
                     where user_id in ('00000000-0000-0000-0000-00000000aa11', '00000000-0000-0000-0000-00000000aa12') $$,
  $$ values ('00000000-0000-0000-0000-00000000aa11'::uuid) $$, 'the job sees the account waiting, and not the one that didn''t ask');
select throws_ok($$ select private.delete_account('00000000-0000-0000-0000-00000000aa11') $$, 'P0001', 'files_still_in_r2',
  'the account isn''t deleted while its files are still in R2');
select private.forget_file(id) from private.account_files('00000000-0000-0000-0000-00000000aa11');
select is(private.delete_account('00000000-0000-0000-0000-00000000aa11'), true, 'once the files are gone, the account is deleted');
select ok(
  not exists (select 1 from public.profiles where id = '00000000-0000-0000-0000-00000000aa11')
  and not exists (select 1 from public.memberships where user_id = '00000000-0000-0000-0000-00000000aa11')
  and not exists (select 1 from auth.users where id = '00000000-0000-0000-0000-00000000aa11'),
  'with everything that was theirs');
select ok(exists (select 1 from public.files where id = '00000000-0000-0000-0000-00000000ac02'), 'another member''s file is untouched');
select is(private.delete_account('00000000-0000-0000-0000-00000000aa12'), false, 'an account that didn''t ask is never deleted');

select * from finish();
rollback;
