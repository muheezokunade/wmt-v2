-- SIGNUP-NEXT, third step (20270223024000): deleting an account also deletes the places and event registrations saved under
-- another spelling of the same Gmail mailbox, only when no other account has that mailbox. Made-up rows; rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(9);

create function pg_temp.u(n integer) returns uuid language sql as $$ select ('0de60000-0000-4000-8000-0000000000a' || n)::uuid $$;
-- 1 saved with dots and signed in without. 2 and 3 share a mailbox. 4 isn't Gmail. 5 never confirmed its address.
insert into auth.users (id, email, email_confirmed_at) values
  (pg_temp.u(1), 'zzdelone@gmail.com', now()),
  (pg_temp.u(2), 'zz.del.two@gmail.com', now()), (pg_temp.u(3), 'ZzDelTwo@googlemail.com', now()),
  (pg_temp.u(4), 'zzdelfour@example.test', now()),
  (pg_temp.u(5), 'zzdelfive@gmail.com', null);
insert into public.spaces (id, slug, name) values ('0de60000-0000-4000-8000-0000000000b1', 'del-mailbox', 'Made-up group');
insert into public.events (space_id, key, title, starts_at, ends_at) values
  ('0de60000-0000-4000-8000-0000000000b1', 'del-mailbox-one', 'One', now() + interval '5 days', now() + interval '5 days 1 hour');
insert into public.website_registrations (space_id, season, first_name, email, whatsapp, focus)
select '0de60000-0000-4000-8000-0000000000b1', '2027', 'Made-up', e, '+2348000000001', array['Study']
  from unnest(array['zz.del.one@gmail.com', 'zz.del.two@gmail.com', 'zzdeltwo@gmail.com', 'zz.del.four@example.test', 'zz.del.five@gmail.com']) e;
insert into public.event_registrations (event_key, first_name, email, whatsapp)
select 'del-mailbox-one', 'Made-up', e, '+2348000000001'
  from unnest(array['z.z.del.one@gmail.com', 'zz.del.two@gmail.com', 'zzdeltwo@gmail.com', 'zz.del.four@example.test', 'zz.del.five@gmail.com']) e;

create function pg_temp.left_for(e text) returns text language sql as $$
  select (select count(*) from public.website_registrations where email = e and space_id = '0de60000-0000-4000-8000-0000000000b1')
      || ' and ' || (select count(*) from public.event_registrations where email = e and event_key = 'del-mailbox-one') $$;

select private.delete_sign_ups(pg_temp.u(1));
select is(pg_temp.left_for('zz.del.one@gmail.com') || ', ' || pg_temp.left_for('z.z.del.one@gmail.com'), '0 and 0, 0 and 0',
  'one account for the mailbox: the place and the event registration saved with dots go');

select private.delete_sign_ups(pg_temp.u(3));
select is(pg_temp.left_for('zzdeltwo@gmail.com'), '1 and 1', 'two accounts, one mailbox: another spelling than the account''s own stays');
select is(pg_temp.left_for('zz.del.two@gmail.com'), '1 and 1', 'and so does the other account''s');
select private.delete_sign_ups(pg_temp.u(2));
select is(pg_temp.left_for('zz.del.two@gmail.com'), '0 and 0', 'the exact spelling goes, as before');
select is(pg_temp.left_for('zzdeltwo@gmail.com'), '1 and 1', 'and another spelling stays while two accounts share the mailbox');

select private.delete_sign_ups(pg_temp.u(4));
select is(pg_temp.left_for('zz.del.four@example.test'), '1 and 1', 'outside Gmail the dots count: nothing else goes');

select private.delete_sign_ups(pg_temp.u(5));
select is(pg_temp.left_for('zz.del.five@gmail.com'), '1 and 1', 'an address never confirmed deletes nothing, as before');

select ok(position('place_matches' in pg_get_functiondef('private.delete_sign_ups(uuid)'::regprocedure)) > 0, 'the update is in');
select ok(not has_function_privilege('authenticated', 'private.delete_sign_ups(uuid)', 'execute'), 'members still can''t call it');

select * from finish();
rollback;
