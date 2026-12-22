-- PAUSE-OVERLAP (Reviewer's review of #650, #27, 22 Dec): no two live pauses of one member share a day. The
-- two-session race is supabase/tests/pause_overlap_race_local.sh.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(9);

insert into auth.users (id, email) values
  ('9e500000-0000-4000-8000-0000000000e1', 'pause-ov-1@example.test'), ('9e500000-0000-4000-8000-0000000000e2', 'pause-ov-2@example.test');
insert into public.spaces (id, slug, name) values
  ('9e500000-0000-4000-8000-0000000000a1', 'pause-ov-1', 'One'), ('9e500000-0000-4000-8000-0000000000a2', 'pause-ov-2', 'Two');
create function pg_temp.pause(p_space int, p_user int, p_from date, p_to date) returns void language sql as $$
  insert into public.pauses (space_id, user_id, start_day, end_day)
  values (('9e500000-0000-4000-8000-0000000000a' || p_space)::uuid, ('9e500000-0000-4000-8000-0000000000e' || p_user)::uuid, p_from, p_to) $$;

select lives_ok($$ select pg_temp.pause(1, 1, '2027-03-10', '2027-03-16') $$, 'PAUSE-OVERLAP-1: a pause goes in');
select throws_ok($$ select pg_temp.pause(1, 1, '2027-03-16', '2027-03-20') $$, '23P01', null, 'PAUSE-OVERLAP-2: one that shares its last day is refused by the table');
select lives_ok($$ select pg_temp.pause(1, 1, '2027-03-17', '2027-03-20') $$, 'PAUSE-OVERLAP-3: one from the day after is fine');
select lives_ok($$ select pg_temp.pause(2, 1, '2027-03-10', '2027-03-16') $$, 'PAUSE-OVERLAP-4: so is the same week in another Space');
select lives_ok($$ select pg_temp.pause(1, 2, '2027-03-10', '2027-03-16') $$, 'PAUSE-OVERLAP-5: and another member''s');
update public.pauses set cancelled_at = now() where user_id = '9e500000-0000-4000-8000-0000000000e2';
select lives_ok($$ select pg_temp.pause(1, 2, '2027-03-12', '2027-03-13') $$, 'PAUSE-OVERLAP-6: a cancelled pause holds no days');
select throws_ok($$ update public.pauses set cancelled_at = null where user_id = '9e500000-0000-4000-8000-0000000000e2' $$, '23P01', null,
  'PAUSE-OVERLAP-7: and can''t come back over a live one');
select is((select count(*)::int from pg_proc p where p.oid in (
    'public.request_pause(uuid, date, date, boolean, uuid[], text, uuid)'::regprocedure,
    'public.admin_create_pause(uuid, uuid, date, date, boolean, uuid[], text)'::regprocedure,
    'private.apply_pause_request(uuid, date, uuid, text)'::regprocedure)
    and position('private.lock_pauses(' in p.prosrc) between 1 and position('private.pause_overlaps(' in p.prosrc)), 3,
  'PAUSE-OVERLAP-8: asking, pausing directly and approving all wait their turn before the check');
select ok(not has_function_privilege('authenticated', 'private.lock_pauses(uuid, uuid)', 'execute'), 'PAUSE-OVERLAP-9: members can''t take the lock themselves');

select * from finish();
rollback;
