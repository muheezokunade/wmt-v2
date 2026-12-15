-- F19-R4 (F-19 review, #381): one Space's admin can't end buddy pairs in another Space by changing a
-- member's gender. Before: the change ended the member's mismatched pairs in every Space, with audit rows
-- in that Space naming the other Space's admin. Synthetic users only.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(6);

select set_config('wmt.test_now', '2027-03-10 08:00+00', true);
insert into auth.users (id, email)
select ('f19a4000-0000-4000-8000-0000000000' || x)::uuid, 'f19r4-' || x || '@example.test'
  from unnest(array['a1', 'a2', 'b1', 'c1', 'c2', 'c3']) x;
insert into public.spaces (id, slug, name) values
  ('f19a4000-0000-4000-8000-0000000000aa', 'f19-r4-a', 'F19 R4 A'),
  ('f19a4000-0000-4000-8000-0000000000bb', 'f19-r4-b', 'F19 R4 B');
insert into public.space_settings (space_id) values
  ('f19a4000-0000-4000-8000-0000000000aa'), ('f19a4000-0000-4000-8000-0000000000bb');
-- a1 owns A and a2 is an admin of A; b1 owns B. c1 is in both Spaces, buddied with c2 in B and c3 in A.
insert into public.memberships (space_id, user_id, role)
select s::uuid, ('f19a4000-0000-4000-8000-0000000000' || u)::uuid, r::public.space_role
  from (values ('f19a4000-0000-4000-8000-0000000000aa', 'a1', 'owner'), ('f19a4000-0000-4000-8000-0000000000aa', 'a2', 'admin'),
               ('f19a4000-0000-4000-8000-0000000000aa', 'c1', 'member'), ('f19a4000-0000-4000-8000-0000000000aa', 'c3', 'member'),
               ('f19a4000-0000-4000-8000-0000000000bb', 'b1', 'owner'), ('f19a4000-0000-4000-8000-0000000000bb', 'c1', 'member'),
               ('f19a4000-0000-4000-8000-0000000000bb', 'c2', 'member')) v(s, u, r);
update public.profiles set gender = 'brother'
 where id in ('f19a4000-0000-4000-8000-0000000000c1', 'f19a4000-0000-4000-8000-0000000000c2', 'f19a4000-0000-4000-8000-0000000000c3');
insert into public.buddy_families (id, space_id, name) values
  ('f19a4000-0000-4000-8000-0000000000fa', 'f19a4000-0000-4000-8000-0000000000aa', 'Family A'),
  ('f19a4000-0000-4000-8000-0000000000fb', 'f19a4000-0000-4000-8000-0000000000bb', 'Family B');
insert into public.buddy_pairs (id, space_id, family_id, member_a, member_b, started_on) values
  ('f19a4000-0000-4000-8000-0000000000e1', 'f19a4000-0000-4000-8000-0000000000aa', 'f19a4000-0000-4000-8000-0000000000fa',
   'f19a4000-0000-4000-8000-0000000000c1', 'f19a4000-0000-4000-8000-0000000000c3', '2027-03-01'),
  ('f19a4000-0000-4000-8000-0000000000e2', 'f19a4000-0000-4000-8000-0000000000bb', 'f19a4000-0000-4000-8000-0000000000fb',
   'f19a4000-0000-4000-8000-0000000000c1', 'f19a4000-0000-4000-8000-0000000000c2', '2027-03-01');

create function pg_temp.act_as(p_user text) returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', 'f19a4000-0000-4000-8000-0000000000' || p_user,
    'role', 'authenticated', 'aal', 'aal2')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.ended(p_pair text) returns boolean language sql security definer as $$
  select ended_on is not null from public.buddy_pairs where id = ('f19a4000-0000-4000-8000-0000000000' || p_pair)::uuid
$$;
create function pg_temp.gender(p_user text) returns text language sql security definer as $$
  select gender from public.profiles where id = ('f19a4000-0000-4000-8000-0000000000' || p_user)::uuid
$$;
grant execute on function pg_temp.ended(text), pg_temp.gender(text) to authenticated;

-- A's admin, who has no role in B, can't make a change that would end c1's pair in B.
select pg_temp.act_as('a2');
select throws_ok($$ select public.set_member_gender('f19a4000-0000-4000-8000-0000000000aa', 'f19a4000-0000-4000-8000-0000000000c1', 'sister') $$,
  'P0001', 'buddy_in_other_space', 'F19-R4: an admin of one Space cannot end buddy pairs in another');
select is(pg_temp.ended('e2'), false, 'F19-R4: the pair in the other Space is untouched');
select is(pg_temp.gender('c1'), 'brother', 'F19-R4: and nothing was changed');

-- Someone who runs both Spaces (owner of A, admin of B) still can, and it ends both pairs.
reset role;
insert into public.memberships (space_id, user_id, role) values
  ('f19a4000-0000-4000-8000-0000000000bb', 'f19a4000-0000-4000-8000-0000000000a1', 'admin');
select pg_temp.act_as('a1');
select is(public.set_member_gender('f19a4000-0000-4000-8000-0000000000aa', 'f19a4000-0000-4000-8000-0000000000c1', 'sister'), 2,
  'F19-R4: an admin of both Spaces can change it');
select is(pg_temp.ended('e1'), true, 'F19-R4: the pair in this Space ends');
select is(pg_temp.ended('e2'), true, 'F19-R4: and the pair in the other Space, where they are also an admin');

select * from finish();
rollback;
