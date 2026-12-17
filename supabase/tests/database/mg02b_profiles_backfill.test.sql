-- MG-02b: accounts made before the migrations ran on production have no profile, because the
-- new-user trigger didn't exist yet (15 Dec, #447). The app then shows "open your invite link".
-- private.backfill_missing_profiles() gives each such account the empty profile the trigger would
-- have made, and leaves every existing profile as it is. Synthetic accounts only.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(7);

-- Two accounts made "before the trigger": the profile the trigger makes is removed, which leaves
-- them as production's older accounts are (the test can't switch off a trigger on auth.users).
insert into auth.users (id, email, raw_user_meta_data) values
  ('b0200000-0000-4000-8000-0000000000e1', 'mg02b-old-google@example.test', '{"full_name": "Test Older"}'),
  ('b0200000-0000-4000-8000-0000000000e2', 'mg02b-old-code@example.test', '{}');
delete from public.profiles
 where id in ('b0200000-0000-4000-8000-0000000000e1', 'b0200000-0000-4000-8000-0000000000e2');
-- One account made after, whose profile is already filled in.
insert into auth.users (id, email) values ('b0200000-0000-4000-8000-0000000000e3', 'mg02b-new@example.test');
update public.profiles set first_name = 'Kept', time_zone = 'Europe/London'
 where id = 'b0200000-0000-4000-8000-0000000000e3';

select is((select count(*)::int from auth.users u
            where u.email like 'mg02b-%@example.test'
              and not exists (select 1 from public.profiles p where p.id = u.id)), 2,
  'MG-02b: before the backfill, the two older accounts have no profile');

create temp table mg02b_first on commit drop as select private.backfill_missing_profiles() as added;

select ok((select added from mg02b_first) >= 2,
  'MG-02b: the backfill reports how many profiles it added');

select is((select count(*)::int from auth.users u
            where not exists (select 1 from public.profiles p where p.id = u.id)), 0,
  'MG-02b: after the backfill, every sign-in account has a profile');

select results_eq(
  $$ select first_name, time_zone from public.profiles
      where id in ('b0200000-0000-4000-8000-0000000000e1', 'b0200000-0000-4000-8000-0000000000e2') order by id $$,
  $$ values (null::text, 'Africa/Lagos'::text), (null::text, 'Africa/Lagos'::text) $$,
  'MG-02b: each older account gets the same empty profile the new-user trigger makes');

select results_eq(
  $$ select first_name, time_zone from public.profiles where id = 'b0200000-0000-4000-8000-0000000000e3' $$,
  $$ values ('Kept'::text, 'Europe/London'::text) $$,
  'MG-02b: an existing profile is left exactly as it was');

select is(private.backfill_missing_profiles(), 0,
  'MG-02b: running it again adds nothing');

select ok(not has_function_privilege('authenticated', 'private.backfill_missing_profiles()', 'EXECUTE')
          and not has_function_privilege('anon', 'private.backfill_missing_profiles()', 'EXECUTE'),
  'MG-02b: members and signed-out callers cannot run the backfill');

select * from finish();
rollback;
