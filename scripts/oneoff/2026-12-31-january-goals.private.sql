-- Read-only, for Thursday 31 December after noon: did everyone's December goals carry on into January, and who has no
-- city or location for prayer times (no Solah alerts without one). First totals, then the first names of anyone whose goals
-- didn't carry on. PRIVATE: go-live encrypts the whole output to ops/oneoff-recipient.pem.
begin transaction read only;
set local statement_timeout = '30s';
with people as (
  select m.space_id, m.user_id, p.first_name, p.prayer_city,
         (select count(*) from public.goals g where g.space_id = m.space_id and g.owner_id = m.user_id and g.month = '2026-12-01' and g.dropped_from is null) as december,
         (select count(*) from public.goals g where g.space_id = m.space_id and g.owner_id = m.user_id and g.month = '2027-01-01' and g.dropped_from is null) as january,
         (select count(*) from private.tasks_on(m.space_id, m.user_id, '2027-01-01') t where t.builtin is null) as actions,
         exists (select 1 from private.month_plans x where x.space_id = m.space_id and x.user_id = m.user_id and x.month = '2027-01-01' and x.planned_at is not null) as planned,
         exists (select 1 from public.prayer_locations l where l.user_id = m.user_id) as located
    from public.memberships m join public.profiles p on p.id = m.user_id
   where m.status = 'active')
select count(*) as active,
       count(*) filter (where december > 0) as had_december_goals,
       count(*) filter (where december > 0 and january > 0) as have_january_goals,
       count(*) filter (where december > 0 and january = 0 and planned) as planned_none,
       count(*) filter (where december > 0 and january = 0 and not planned) as not_carried,
       count(*) filter (where december = 0 and january = 0) as no_goals_at_all,
       count(*) filter (where january > 0 and actions = 0) as goals_but_no_action_on_the_1st,
       count(*) filter (where coalesce(btrim(prayer_city), '') = '' and not located) as no_place_for_prayer_times
  from people;
select p.first_name, count(g.id) as december_goals
  from public.memberships m join public.profiles p on p.id = m.user_id
  join public.goals g on g.space_id = m.space_id and g.owner_id = m.user_id and g.month = '2026-12-01' and g.dropped_from is null
 where m.status = 'active'
   and not exists (select 1 from public.goals n where n.space_id = m.space_id and n.owner_id = m.user_id and n.month = '2027-01-01' and n.dropped_from is null)
   and not exists (select 1 from private.month_plans x where x.space_id = m.space_id and x.user_id = m.user_id and x.month = '2027-01-01' and x.planned_at is not null)
 group by p.id, p.first_name order by 1;
rollback;
