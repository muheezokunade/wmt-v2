-- F19-R2 and F19-R3 (F-19 review, #381): leaving a Space, or being removed from it, ends the access that
-- family, buddy, mentor and pardon-panel rows gave. Before: removed reviewers still voted (and counted in
-- the panel), and removed members still nudged, posted in and read their old family's thread.
-- Synthetic users only.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(9);

select set_config('wmt.test_now', '2027-03-10 08:00+00', true);
insert into auth.users (id, email)
select ('f19a2000-0000-4000-8000-0000000000' || x)::uuid, 'f19r2-' || x || '@example.test'
  from unnest(array['a1', 'a2', 'a3', 'a4', 'c1', 'c2']) x;
insert into public.spaces (id, slug, name) values ('f19a2000-0000-4000-8000-0000000000aa', 'f19-r2', 'F19 R2');
insert into public.space_settings (space_id) values ('f19a2000-0000-4000-8000-0000000000aa');
-- a1 owner, a2 admin, a3 and a4 members; c1 and c2 were members and have been removed.
insert into public.memberships (space_id, user_id, role, status) values
  ('f19a2000-0000-4000-8000-0000000000aa', 'f19a2000-0000-4000-8000-0000000000a1', 'owner', 'active'),
  ('f19a2000-0000-4000-8000-0000000000aa', 'f19a2000-0000-4000-8000-0000000000a2', 'admin', 'active'),
  ('f19a2000-0000-4000-8000-0000000000aa', 'f19a2000-0000-4000-8000-0000000000a3', 'member', 'active'),
  ('f19a2000-0000-4000-8000-0000000000aa', 'f19a2000-0000-4000-8000-0000000000a4', 'member', 'active'),
  ('f19a2000-0000-4000-8000-0000000000aa', 'f19a2000-0000-4000-8000-0000000000c1', 'member', 'removed'),
  ('f19a2000-0000-4000-8000-0000000000aa', 'f19a2000-0000-4000-8000-0000000000c2', 'member', 'left');
-- The pardon panel still lists c1 and c2: nothing closes those rows when a membership ends.
insert into public.pardon_reviewers (space_id, user_id, active)
select 'f19a2000-0000-4000-8000-0000000000aa', ('f19a2000-0000-4000-8000-0000000000' || x)::uuid, true
  from unnest(array['a1', 'a2', 'c1', 'c2']) x;
insert into public.day_results (space_id, user_id, day, status, tasks_total, tasks_done, pct) values
  ('f19a2000-0000-4000-8000-0000000000aa', 'f19a2000-0000-4000-8000-0000000000a3', '2027-03-08', 'missed', 3, 0, 0);
insert into public.pardon_requests (id, space_id, member_id, day, requested_by) values
  ('f19a2000-0000-4000-8000-0000000000ff', 'f19a2000-0000-4000-8000-0000000000aa',
   'f19a2000-0000-4000-8000-0000000000a3', '2027-03-08', 'f19a2000-0000-4000-8000-0000000000a4');
-- c1 is still listed in a3 and a4's family.
insert into public.buddy_families (id, space_id, name) values
  ('f19a2000-0000-4000-8000-0000000000fa', 'f19a2000-0000-4000-8000-0000000000aa', 'Family');
insert into public.buddy_family_members (space_id, family_id, user_id, joined_on)
select 'f19a2000-0000-4000-8000-0000000000aa', 'f19a2000-0000-4000-8000-0000000000fa',
       ('f19a2000-0000-4000-8000-0000000000' || x)::uuid, '2027-03-01'
  from unnest(array['a3', 'a4', 'c1']) x;
insert into public.family_posts (space_id, family_id, author_id, kind, body) values
  ('f19a2000-0000-4000-8000-0000000000aa', 'f19a2000-0000-4000-8000-0000000000fa',
   'f19a2000-0000-4000-8000-0000000000a3', 'text', 'A family note');

create function pg_temp.act_as(p_user text) returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', 'f19a2000-0000-4000-8000-0000000000' || p_user,
    'role', 'authenticated', 'aal', 'aal2')::text, true);
  execute 'set local role authenticated';
end $$;

-- Pardon panel ---------------------------------------------------------------------------------------
select pg_temp.act_as('c1');
select throws_ok($$ select public.vote_pardon('f19a2000-0000-4000-8000-0000000000ff', true) $$,
  '42501', null, 'F19-R2: a removed reviewer cannot vote');
select pg_temp.act_as('a1');
select is((select panel from public.pardons_to_review('f19a2000-0000-4000-8000-0000000000aa')), 2,
  'F19-R2: the panel counts only reviewers who are still members');
select is(public.vote_pardon('f19a2000-0000-4000-8000-0000000000ff', true), 'open', 'F19-R2: one yes of two leaves it open');
select pg_temp.act_as('a2');
select is(public.vote_pardon('f19a2000-0000-4000-8000-0000000000ff', true), 'granted',
  'F19-R2: both members of the panel saying yes grants it');

-- Family ---------------------------------------------------------------------------------------------
select pg_temp.act_as('c1');
select throws_ok($$ select public.nudge_family_member('f19a2000-0000-4000-8000-0000000000aa', 'f19a2000-0000-4000-8000-0000000000a3') $$,
  'P0001', 'not_in_your_family', 'F19-R3: a removed member cannot nudge their old family');
select throws_ok($$ select public.post_family_message('f19a2000-0000-4000-8000-0000000000aa', 'hello') $$,
  'P0001', 'no_family', 'F19-R3: nor post in its thread');
select is((select count(*)::int from public.family_posts), 0, 'F19-R3: nor read it');
select pg_temp.act_as('a3');
select is((select count(*)::int from public.family_posts), 1, 'F19-R3: a member still reads their family''s thread');
select is(public.nudge_family_member('f19a2000-0000-4000-8000-0000000000aa', 'f19a2000-0000-4000-8000-0000000000a4'), 'sent',
  'F19-R3: and still nudges their family');

select * from finish();
rollback;
