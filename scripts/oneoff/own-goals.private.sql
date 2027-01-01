-- Read-only (Muheez, 1 January 2027): which members wrote goals of their own, and which have only the ready-made ones the app
-- offers (src/lib/starterPlan.ts and GOAL_TEMPLATES in src/lib/goals.ts). Counts only: no goal's or action's words are printed.
-- PRIVATE: go-live encrypts the whole output to ops/oneoff-recipient.pem. Names nobody here. Changes nothing.
begin transaction read only;
set local statement_timeout = '30s';
\pset pager off
with ready(title) as (values ('pray all five on time'), ('read qur''an every day'), ('walk every day'), ('sleep earlier'), ('do focused work')),
ready_action(title) as (values ('pray fajr on time'), ('read 2 pages of qur''an'), ('evening muhasabah'), ('walk for 20 minutes'), ('phone away by 10pm'), ('one focused work session')),
g as (
  select g.space_id, g.owner_id, g.id, replace(lower(btrim(g.title)), '’', '''') in (select title from ready) as is_ready,
         (select count(*) from public.tasks t where t.goal_id = g.id and t.builtin is null and t.effective_to is null) as actions,
         (select count(*) from public.tasks t where t.goal_id = g.id and t.builtin is null and t.effective_to is null
            and replace(lower(btrim(t.title)), '’', '''') not in (select title from ready_action)) as own_actions
    from public.goals g where g.month = '2027-01-01' and g.dropped_from is null)
select p.first_name, u.email, coalesce(o.from_old_app, false) as from_old_app, to_char(m.created_at at time zone 'Africa/Lagos', 'DD Mon HH24:MI') as joined,
       count(g.id) filter (where not g.is_ready) as own_goals, count(g.id) filter (where g.is_ready) as ready_goals,
       count(g.id) filter (where g.is_ready and g.own_actions > 0) as ready_goals_with_own_actions,
       coalesce(sum(g.own_actions), 0) as own_actions, coalesce(sum(g.actions), 0) as actions
  from public.memberships m join public.spaces s on s.id = m.space_id and s.slug = 'wmt'
  join public.profiles p on p.id = m.user_id join auth.users u on u.id = m.user_id
  left join public.onboarding o on o.space_id = m.space_id and o.user_id = m.user_id
  left join g on g.space_id = m.space_id and g.owner_id = m.user_id
 where m.status = 'active'
 group by m.space_id, m.user_id, m.created_at, p.first_name, u.email, o.from_old_app
 order by coalesce(o.from_old_app, false), m.created_at;
rollback;
