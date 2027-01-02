-- Read-only (Muheez, 1 January 2027): from which day does each action in January's goals count? First all of them by their
-- first day, then anyone with an action that hasn't started yet, or with a goal and no action at all. No goal's or action's
-- words are printed. PRIVATE: go-live encrypts the whole output to ops/oneoff-recipient.pem. Names nobody here.
begin transaction read only;
set local statement_timeout = '30s';
\pset pager off
\echo 'Actions in January goals, by the first day they count'
with a as (
  select t.owner_id, t.series_id, min(t.effective_from) as starts
    from public.memberships m join public.spaces s on s.id = m.space_id and s.slug = 'wmt'
    join public.goals g on g.space_id = m.space_id and g.owner_id = m.user_id and g.month = date '2027-01-01' and g.dropped_from is null
    join public.tasks t on t.goal_id = g.id and t.builtin is null and (t.effective_to is null or t.effective_to >= date '2027-01-01')
   where m.status = 'active' group by t.owner_id, t.series_id)
select greatest(starts, date '2027-01-01') as first_day, count(*) as actions, count(distinct owner_id) as members from a group by 1 order by 1;
\echo 'Members with something that has not started, or a goal without an action'
with g as (
  select m.space_id, m.user_id, p.first_name, private.member_date(m.space_id, m.user_id) as today, g.id,
         to_char(g.created_at at time zone 'Africa/Lagos', 'DD Mon HH24:MI') as added
    from public.memberships m join public.spaces s on s.id = m.space_id and s.slug = 'wmt' join public.profiles p on p.id = m.user_id
    join public.goals g on g.space_id = m.space_id and g.owner_id = m.user_id and g.month = date '2027-01-01' and g.dropped_from is null
   where m.status = 'active'),
n as (
  select g.*, (select count(*) from public.tasks t where t.goal_id = g.id and t.builtin is null and (t.effective_to is null or t.effective_to >= g.today)) as actions,
         (select count(*) from public.tasks t where t.goal_id = g.id and t.builtin is null and t.effective_from > g.today and (t.effective_to is null or t.effective_to >= t.effective_from)) as later,
         (select min(t.effective_from) from public.tasks t where t.goal_id = g.id and t.builtin is null and t.effective_from > g.today) as next_start
    from g)
select first_name, count(*) as goals, sum(actions) as actions, sum(later) as not_started, min(next_start) as starts, count(*) filter (where actions = 0) as goals_without_action, max(added) as last_added
  from n group by space_id, user_id, first_name having sum(later) > 0 or count(*) filter (where actions = 0) > 0 order by sum(later) desc, first_name;
\echo 'Active members with no January goal at all'
select p.first_name from public.memberships m join public.spaces s on s.id = m.space_id and s.slug = 'wmt' join public.profiles p on p.id = m.user_id
 where m.status = 'active' and not exists (select 1 from public.goals g where g.space_id = m.space_id and g.owner_id = m.user_id and g.month = date '2027-01-01' and g.dropped_from is null) order by 1;
\echo 'Who has actions whose first day is yesterday, today or later (after the 1st)'
with a as (
  select m.user_id, p.first_name, t.series_id, min(t.effective_from) as starts
    from public.memberships m join public.spaces s on s.id = m.space_id and s.slug = 'wmt' join public.profiles p on p.id = m.user_id
    join public.goals g on g.space_id = m.space_id and g.owner_id = m.user_id and g.month = date '2027-01-01' and g.dropped_from is null
    join public.tasks t on t.goal_id = g.id and t.builtin is null and (t.effective_to is null or t.effective_to >= date '2027-01-01')
   where m.status = 'active' group by m.user_id, p.first_name, t.series_id)
select starts as first_day, first_name, count(*) as actions from a where starts > date '2027-01-01'
   and starts >= (now() at time zone 'Africa/Lagos')::date - 1 group by starts, user_id, first_name order by 1, 3 desc, 2;
rollback;
