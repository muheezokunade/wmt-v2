-- G-20: the inbox. A member reads and marks only their own notifications, and only those that
-- have reached them. u1 has two delivered and one still queued for later; u2 has one.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(9);

insert into auth.users (id, email) values
  ('a2000000-0000-4000-8000-0000000020e1', 'g20-u1@example.test'),
  ('a2000000-0000-4000-8000-0000000020e2', 'g20-u2@example.test');
insert into public.spaces (id, slug, name) values ('a2000000-0000-4000-8000-0000000020a1', 'g20-inbox', 'Inbox');
insert into public.memberships (space_id, user_id) values
  ('a2000000-0000-4000-8000-0000000020a1', 'a2000000-0000-4000-8000-0000000020e1'),
  ('a2000000-0000-4000-8000-0000000020a1', 'a2000000-0000-4000-8000-0000000020e2');
insert into public.notifications (id, space_id, user_id, kind, title, body, dedupe_key, send_after) values
  ('a2000000-0000-4000-8000-0000000020c1', 'a2000000-0000-4000-8000-0000000020a1', 'a2000000-0000-4000-8000-0000000020e1',
   'morning', 'Your plan for today', 'Three actions today.', 'g20-1', now() - interval '3 hours'),
  ('a2000000-0000-4000-8000-0000000020c2', 'a2000000-0000-4000-8000-0000000020a1', 'a2000000-0000-4000-8000-0000000020e1',
   'nudge', 'Halfway there?', 'You are at 40%.', 'g20-2', now() - interval '1 hour'),
  ('a2000000-0000-4000-8000-0000000020c3', 'a2000000-0000-4000-8000-0000000020a1', 'a2000000-0000-4000-8000-0000000020e1',
   'morning', 'Tomorrow''s plan', 'Later.', 'g20-3', now() + interval '6 hours'),
  ('a2000000-0000-4000-8000-0000000020c4', 'a2000000-0000-4000-8000-0000000020a1', 'a2000000-0000-4000-8000-0000000020e2',
   'nudge', 'Halfway there?', 'You are at 20%.', 'g20-4', now() - interval '1 hour');

create function pg_temp.act_as(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;

select pg_temp.act_as('a2000000-0000-4000-8000-0000000020e1');
select is((select count(*)::int from public.notifications where send_after <= now() and read_at is null), 2,
  'u1 sees her two delivered, unread notifications (the bell count)');
select is((select count(*)::int from public.notifications where user_id = 'a2000000-0000-4000-8000-0000000020e2'), 0,
  'and nobody else''s');
select is(public.mark_notifications_read(array['a2000000-0000-4000-8000-0000000020c1']::uuid[]), 1, 'opening one marks it read');
select is(public.mark_notifications_read(array['a2000000-0000-4000-8000-0000000020c4']::uuid[]), 0, 'she can''t mark someone else''s');
select is(public.mark_notifications_read(array['a2000000-0000-4000-8000-0000000020c3']::uuid[]), 0, 'nor one that hasn''t reached her yet');
select is(public.mark_notifications_read(), 1, 'Mark all read: the one left');
select is((select count(*)::int from public.notifications where send_after <= now() and read_at is null), 0, 'the bell clears');
reset role;
select is((select read_at from public.notifications where id = 'a2000000-0000-4000-8000-0000000020c3'), null,
  'the queued one stays unread for when it arrives');
select set_config('request.jwt.claims', '', true);
select throws_ok($$ select public.mark_notifications_read() $$, '42501', 'not_signed_in', 'signed out: no');

select * from finish();
rollback;
