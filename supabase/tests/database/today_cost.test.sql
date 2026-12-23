-- TODAY-COST: opening Today stays quick as members and ticks grow. How many times the reader is looked up must not
-- grow with the Space; scripts/load/load-1000.sql times it with 1,000 members and 250,000 ticks.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(7);

select is((select prorows::int from pg_proc where oid = 'private.tasks_on(uuid, uuid, date)'::regprocedure), 10,
  'Postgres is told a day has about ten actions (a later "create or replace" must keep "rows 10")');
select ok((select prosrc like '%(select private.current_user_id())%' and prosrc !~ '= private\.current_user_id\(\)'
             from pg_proc where oid = 'private.shares_family(uuid, uuid)'::regprocedure),
  'the family check asks who is reading once, not once for every member of every family');

-- The check still answers the same: a family of four, where one leaves tomorrow, one left yesterday, and one stopped.
insert into auth.users (id, email) select ('70da0000-0000-4000-8000-00000000000' || n)::uuid, 'today-cost-' || n || '@example.test' from generate_series(1, 5) n;
insert into public.spaces (id, slug, name) values ('70da0000-0000-4000-8000-0000000000a1', 'today-cost', 'Today cost');
insert into public.memberships (space_id, user_id, status)
select '70da0000-0000-4000-8000-0000000000a1', ('70da0000-0000-4000-8000-00000000000' || n)::uuid, case when n = 4 then 'left' else 'active' end from generate_series(1, 5) n;
insert into public.buddy_families (id, space_id, name) values ('70da0000-0000-4000-8000-0000000000fa', '70da0000-0000-4000-8000-0000000000a1', 'Today cost family');
insert into public.buddy_family_members (space_id, family_id, user_id, joined_on, left_on)
select '70da0000-0000-4000-8000-0000000000a1', '70da0000-0000-4000-8000-0000000000fa', ('70da0000-0000-4000-8000-00000000000' || n)::uuid, '2026-01-01',
       private.member_today('70da0000-0000-4000-8000-000000000001') + case n when 2 then 1 when 3 then -1 end
  from generate_series(1, 4) n;

create function pg_temp.sees(p_reader int, p_target int) returns boolean language plpgsql as $$ begin
  perform set_config('request.jwt.claims', case when p_reader = 0 then '' else json_build_object('sub', '70da0000-0000-4000-8000-00000000000' || p_reader, 'role', 'authenticated')::text end, true);
  return private.shares_family(('70da0000-0000-4000-8000-00000000000' || p_target)::uuid, '70da0000-0000-4000-8000-0000000000a1');
end $$;
select ok(pg_temp.sees(1, 2) and pg_temp.sees(2, 1), 'someone who leaves tomorrow is still family today, both ways');
select ok(not pg_temp.sees(1, 3) and not pg_temp.sees(3, 1), 'someone who left yesterday is not, either way');
select ok(not pg_temp.sees(1, 4) and not pg_temp.sees(4, 1), 'nor someone whose membership has ended, either way');
select ok(not pg_temp.sees(5, 1) and not pg_temp.sees(1, 5), 'nor someone outside the family');
select ok(not pg_temp.sees(0, 1), 'and nobody signed out sees anyone');

select * from finish();
rollback;
