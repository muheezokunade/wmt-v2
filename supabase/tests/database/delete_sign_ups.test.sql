-- DELETE-SIGN-UPS (Muheez, 22 Dec): deleting an account deletes that person's 2027 and event sign-ups, and nobody else's.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(12);

create function pg_temp.u(n integer) returns uuid language sql as $$ select ('0de50000-0000-4000-8000-0000000000a' || n)::uuid $$;
-- 1 leaves, 2 stays, 3 never confirmed the address they typed, 4 leaves and never signed up.
insert into auth.users (id, email, email_confirmed_at) values
  (pg_temp.u(1), 'Leaves@Example.test', now()), (pg_temp.u(2), 'stays@example.test', now()),
  (pg_temp.u(3), 'not-theirs@example.test', null), (pg_temp.u(4), 'none@example.test', now());
insert into public.spaces (id, slug, name) values ('0de50000-0000-4000-8000-0000000000b1', 'del-sign', 'Sign-ups');
insert into public.memberships (space_id, user_id) select '0de50000-0000-4000-8000-0000000000b1', pg_temp.u(n) from generate_series(1, 4) n;
insert into public.events (space_id, key, title, starts_at, ends_at) values
  ('0de50000-0000-4000-8000-0000000000b1', 'del-sign-one', 'One', now() + interval '5 days', now() + interval '5 days 1 hour'),
  ('0de50000-0000-4000-8000-0000000000b1', 'del-sign-two', 'Two', now() + interval '9 days', now() + interval '9 days 1 hour');

-- Everyone below shares the name and the phone number of the one who leaves.
insert into public.website_registrations (space_id, season, first_name, email, whatsapp, focus)
select '0de50000-0000-4000-8000-0000000000b1', s, 'Sample', e, '+2348000000001', array['Study']
  from unnest(array['2027', '2028']) s, unnest(array['leaves@example.test', 'stays@example.test', 'not-theirs@example.test', 'no-account@example.test']) e;
insert into public.event_registrations (event_key, first_name, email, whatsapp)
select k, 'Sample', e, '+2348000000001'
  from unnest(array['del-sign-one', 'del-sign-two']) k, unnest(array['leaves@example.test', 'stays@example.test', 'not-theirs@example.test', 'no-account@example.test']) e;
insert into public.invoices (space_id, user_id, amount_kobo, currency, status, kind)
values ('0de50000-0000-4000-8000-0000000000b1', pg_temp.u(1), 500000, 'NGN', 'paid', 'membership');

create function pg_temp.left_for(e text) returns text language sql as $$
  select (select count(*) from public.website_registrations where email = e and space_id = '0de50000-0000-4000-8000-0000000000b1')
      || ' and ' || (select count(*) from public.event_registrations where email = e and event_key like 'del-sign-%') $$;

select is(private.delete_account(pg_temp.u(1)), false, 'somebody who hasn''t asked isn''t deleted');
select is(pg_temp.left_for('leaves@example.test'), '2 and 2', 'and their sign-ups stay');

update public.profiles set deletion_requested_at = now() where id in (pg_temp.u(1), pg_temp.u(3), pg_temp.u(4));
select is(private.delete_account(pg_temp.u(1)), true, 'they ask, and the job deletes the account');
select is(pg_temp.left_for('leaves@example.test'), '0 and 0', 'every 2027 and event sign-up with their email address goes, however it was typed');
select is(pg_temp.left_for('stays@example.test'), '2 and 2', 'another member with the same name and phone number keeps theirs');
select is(pg_temp.left_for('no-account@example.test'), '2 and 2', 'and so does somebody with no account');
select is((select count(*)::int || ' ' || count(user_id) from public.invoices where space_id = '0de50000-0000-4000-8000-0000000000b1'), '1 0',
  'the payment record stays, without the person');

select is(private.delete_account(pg_temp.u(3)), true, 'an account whose email address was never confirmed is deleted');
select is(pg_temp.left_for('not-theirs@example.test'), '2 and 2', 'without touching sign-ups at an address it never proved was its own');
select is(private.delete_account(pg_temp.u(4)), true, 'an account with no sign-ups is deleted as before');

select ok(not has_function_privilege('authenticated', 'private.delete_sign_ups(uuid)', 'execute')
      and not has_function_privilege('anon', 'private.delete_sign_ups(uuid)', 'execute'), 'members can''t call it');
-- A new table that keeps somebody's email address has to be thought about here.
select is((
  select array_agg(c.table_name::text order by c.table_name::text collate "C") from information_schema.columns c join pg_tables t on t.schemaname = c.table_schema and t.tablename = c.table_name
   where c.table_schema = 'public' and c.column_name = 'email'),
  array['billing_customers', 'event_feedback', 'event_registrations', 'website_registrations'], 'no other table keeps an email address');

select * from finish();
rollback;
