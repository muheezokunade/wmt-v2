-- Staging only, for Muheez's testing (reviewer's request on #27, 3 Dec: a test added a duplicate
-- goal "Walk every day" to Muheez's account, and goals can't be dropped before the month-end
-- window). Run by .github/workflows/staging-tools.yml with psql -v first_name=... -v goal_title=...
--
-- Drops the member's NEWEST goal this month with exactly that title, from the start of its month,
-- so it and its actions leave Goals and Today. Nothing is deleted: dropped_from can be cleared to
-- bring it back. Stops unless exactly one active WMT member has that first name and at least one
-- live goal this month has that title.
\set ON_ERROR_STOP on
begin;

create temp table target on commit drop as
select m.space_id, m.user_id, (now() at time zone private.member_time_zone(m.space_id, m.user_id))::date as today
  from public.memberships m
  join public.spaces sp on sp.id = m.space_id and sp.slug = 'wmt'
  join public.profiles p on p.id = m.user_id
 where m.status = 'active' and lower(p.first_name) = lower(:'first_name');

do $$
declare n integer := (select count(*) from target);
begin
  if n <> 1 then raise exception 'Expected exactly one active WMT member with that first name, found %', n; end if;
end $$;

\echo 'Before: this month''s goals'
select g.title, g.target_value, g.target_unit, g.created_at, g.dropped_from
  from public.goals g join target t on g.space_id = t.space_id and g.owner_id = t.user_id
 where g.month = date_trunc('month', t.today)::date
 order by g.created_at;

select set_config('drop.title', :'goal_title', true);

create temp table victim on commit drop as
select g.id, g.space_id, g.month
  from public.goals g join target t on g.space_id = t.space_id and g.owner_id = t.user_id
 where g.month = date_trunc('month', t.today)::date and g.dropped_from is null and g.title = :'goal_title'
 order by g.created_at desc
 limit 1;

-- Only for duplicates: at least two live goals with that title, so the member's own one stays.
-- (4 Dec: run twice, it dropped Muheez's own goal once the duplicate was already gone.)
do $$
declare n integer := (select count(*) from public.goals g join target t on g.space_id = t.space_id and g.owner_id = t.user_id
                        where g.month = date_trunc('month', t.today)::date and g.dropped_from is null and g.title = current_setting('drop.title'));
begin
  if n < 2 then raise exception 'Only % live goal(s) with that title: nothing is a duplicate, so nothing is dropped', n; end if;
end $$;

update public.goals g set dropped_from = v.month from victim v where g.id = v.id;
insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
select space_id, null, 'goal.dropped', 'goals', id, '{"by": "staging-tools", "staging_only": true, "reason": "duplicate test goal"}'::jsonb
  from victim;

\echo 'After: this month''s goals'
select g.title, g.target_value, g.target_unit, g.created_at, g.dropped_from
  from public.goals g join target t on g.space_id = t.space_id and g.owner_id = t.user_id
 where g.month = date_trunc('month', t.today)::date
 order by g.created_at;

commit;
