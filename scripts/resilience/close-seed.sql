-- F-17: made-up members for close_cut.py. Throwaway database only; it refuses one that holds a group already.
-- 200 members in 100 buddy pairs, three daily actions each, on Wednesday 10 March 2027 (Lagos, closing at 23:00).
-- Of every ten: seven tick all three (perfect), two tick one and one ticks nothing (missed).
do $$ begin
  if exists (select 1 from public.spaces) and exists (select 1 from public.memberships) then
    raise exception 'This database has members in it. Use a throwaway one.';
  end if;
end $$;
select set_config('wmt.test_now', '2027-03-10 18:00+00', false) \g /dev/null

insert into public.spaces (id, slug, name) values ('c1050000-0000-4000-8000-000000000001', 'close-cut', 'Close cut');
insert into public.space_settings (space_id, default_time_zone, use_member_time_zone, lock_time, daily_standard_pct)
values ('c1050000-0000-4000-8000-000000000001', 'Africa/Lagos', false, '23:00', 80);

create temporary table people as
select n, ('c1050000-0000-4000-8001-' || lpad(n::text, 12, '0'))::uuid as id from generate_series(1, 200) n;
insert into auth.users (id, email) select id, 'close-cut-' || n || '@example.test' from people;
update public.profiles p set first_name = 'Member ' || l.n, time_zone = 'Africa/Lagos' from people l where p.id = l.id;
insert into public.memberships (space_id, user_id, role, status, created_at)
select 'c1050000-0000-4000-8000-000000000001', id, (case when n = 1 then 'owner' else 'member' end)::public.space_role, 'active', '2027-03-10 05:00+00'
  from people;
insert into public.buddy_pairs (space_id, member_a, member_b, kind, started_on)
select 'c1050000-0000-4000-8000-000000000001', least(a.id, b.id), greatest(a.id, b.id), 'buddy', '2027-03-01'
  from people a join people b on b.n = a.n + 1 where a.n % 2 = 1;
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit)
select ('c1050000-0000-4000-8003-' || lpad(n::text, 12, '0'))::uuid, 'c1050000-0000-4000-8000-000000000001', id,
       '2027-03-01', 'faith', 'Made-up goal', 90, 'times' from people;
insert into public.tasks (space_id, owner_id, goal_id, title, effective_from)
select 'c1050000-0000-4000-8000-000000000001', l.id, ('c1050000-0000-4000-8003-' || lpad(l.n::text, 12, '0'))::uuid, 'Action ' || a, '2027-03-01'
  from people l, generate_series(1, 3) a;
insert into public.task_days (space_id, task_id, owner_id, day, done, ticked_at, mutation_id)
select t.space_id, t.id, t.owner_id, '2027-03-10', true, '2027-03-10 18:00+00', gen_random_uuid()
  from public.tasks t join people l on l.id = t.owner_id
 where l.n % 10 < 7 or (l.n % 10 < 9 and t.title = 'Action 1');

-- What each member must end with, worked out from the rules by hand and not by the app's functions:
-- 3 coins for a perfect day, and 1 more when the buddy's day was perfect.
create table public.f17_expected as
select a.id as user_id, (case when a.n % 10 < 7 then 3 else 0 end) + (case when b.n % 10 < 7 then 1 else 0 end) as coins
  from people a join people b on b.n = case when a.n % 2 = 1 then a.n + 1 else a.n - 1 end;

-- The cut has to land halfway every time, so the 100th day to close waits here until the test cuts it.
create function public.f17_halfway() returns trigger language plpgsql as $$
begin
  if (select count(*) from public.day_results) = 100 and current_setting('f17.stop_halfway', true) = 'on' then
    perform pg_advisory_lock(17, 17);
  end if;
  return null;
end $$;
create trigger f17_halfway after insert on public.day_results for each row execute function public.f17_halfway();
