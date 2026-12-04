-- Staging only. Undoes the last goal drop that staging-tools made for a member: clears that
-- goal's dropped_from (the drop was soft, nothing was deleted) and audits it. Run by
-- .github/workflows/staging-tools.yml with psql -v first_name=...
-- (4 Dec: a second drop-goal run dropped Muheez's own "Walk every day" after the duplicate had
-- already been dropped by a re-run; this puts it back.)
\set ON_ERROR_STOP on
begin;

create temp table target on commit drop as
select m.space_id, m.user_id
  from public.memberships m
  join public.spaces sp on sp.id = m.space_id and sp.slug = 'wmt'
  join public.profiles p on p.id = m.user_id
 where m.status = 'active' and lower(p.first_name) = lower(:'first_name');

do $$
declare n integer := (select count(*) from target);
begin
  if n <> 1 then raise exception 'Expected exactly one active WMT member with that first name, found %', n; end if;
end $$;

create temp table last_drop on commit drop as
select a.target_id as goal_id, a.created_at
  from public.audit_log a
  join public.goals g on g.id = a.target_id
  join target t on t.user_id = g.owner_id and t.space_id = g.space_id
 where a.action = 'goal.dropped' and a.details ->> 'by' = 'staging-tools' and g.dropped_from is not null
 order by a.created_at desc
 limit 1;

do $$
begin
  if not exists (select 1 from last_drop) then raise exception 'No goal dropped by staging-tools to undo'; end if;
end $$;

\echo 'Undoing the drop of:'
select g.title, g.target_value, g.target_unit, g.created_at, g.dropped_from, l.created_at as dropped_at
  from public.goals g join last_drop l on l.goal_id = g.id;

update public.goals g set dropped_from = null from last_drop l where g.id = l.goal_id;
insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
select g.space_id, null, 'goal.restored', 'goals', g.id, '{"by": "staging-tools", "staging_only": true, "reason": "undo last drop"}'::jsonb
  from public.goals g join last_drop l on l.goal_id = g.id;

\echo 'After: this month''s goals'
select g.title, g.target_value, g.target_unit, g.created_at, g.dropped_from
  from public.goals g join target t on g.space_id = t.space_id and g.owner_id = t.user_id
 where g.month = date_trunc('month', now() at time zone 'Africa/Lagos')::date
 order by g.created_at;

commit;
