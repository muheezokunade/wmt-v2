-- Read-only: one member's goals and daily actions this month, for a member who asked WMT to look them over.
-- The member is found by a hash, so nobody is named here. It leaves out "why it matters" and anything about excused days.
-- PRIVATE: go-live encrypts the whole output to ops/oneoff-recipient.pem. Changes nothing.
begin transaction read only;
set local statement_timeout = '30s';
\pset pager off
with who as (
  select m.space_id, m.user_id from public.memberships m join public.spaces s on s.id = m.space_id and s.slug = 'wmt'
   where md5(m.user_id::text) = '9bc35d243a397e8df773fbccbeed03cb')
select g.position, g.pillar, g.title, g.target_value, g.target_unit, coalesce(btrim(g.why), '') <> '' as has_a_why, g.dropped_from
  from who join public.goals g on g.space_id = who.space_id and g.owner_id = who.user_id and g.month = '2027-01-01' order by g.position, g.created_at;
with who as (
  select m.space_id, m.user_id from public.memberships m join public.spaces s on s.id = m.space_id and s.slug = 'wmt'
   where md5(m.user_id::text) = '9bc35d243a397e8df773fbccbeed03cb')
select g.position, g.title as goal, t.title as action, t.schedule, t.days, t.anchor, t.at_time, t.must, t.amount, t.target, t.one_off, t.effective_from, t.effective_to, t.created_at::date as made,
       (select count(*) from public.task_days d where d.task_id = t.id and d.done and d.day >= '2027-01-01') as ticks, left(md5(t.id::text), 8) as ref, left(md5(t.series_id::text), 8) as series
  from who join public.goals g on g.space_id = who.space_id and g.owner_id = who.user_id and g.month = '2027-01-01'
  join public.tasks t on t.goal_id = g.id and t.builtin is null and (t.effective_to is null or t.effective_to >= '2027-01-01')
 order by g.position, g.created_at, t.created_at;
rollback;
