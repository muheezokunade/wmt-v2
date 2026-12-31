-- Read-only, Thursday 31 December: for each member whose December goals haven't carried on into January, what the carry-on
-- (private.carry_month) sees: the time where they are, whether planning is open for them, anything saved just before, a plan
-- already there, and whether their January goals came and were dropped again. No goal's words. PRIVATE: go-live encrypts the
-- whole output to ops/oneoff-recipient.pem.
begin transaction read only;
set local statement_timeout = '30s';
with left_out as (
  select m.space_id, m.user_id, m.created_at as joined, p.first_name, p.time_zone
    from public.memberships m join public.profiles p on p.id = m.user_id
   where m.status = 'active'
     and exists (select 1 from public.goals g where g.space_id = m.space_id and g.owner_id = m.user_id and g.month = '2026-12-01' and g.dropped_from is null)
     and not exists (select 1 from public.goals g where g.space_id = m.space_id and g.owner_id = m.user_id and g.month = '2027-01-01' and g.dropped_from is null)
     and not exists (select 1 from private.month_plans x where x.space_id = m.space_id and x.user_id = m.user_id and x.month = '2027-01-01' and x.planned_at is not null))
select l.first_name, l.time_zone, to_char(now() at time zone private.profile_time_zone(l.user_id), 'Dy HH24:MI') as their_time,
       private.goal_window_open('2027-01-01', l.user_id) as planning_open,
       to_char(l.joined at time zone 'Africa/Lagos', 'DD Mon HH24:MI') as joined,
       (select to_char(max(g.created_at) at time zone 'Africa/Lagos', 'DD Mon HH24:MI') from public.goals g
         where g.space_id = l.space_id and g.owner_id = l.user_id and g.month in ('2026-12-01', '2027-01-01')) as last_goal_saved,
       (select to_char(max(t.created_at) at time zone 'Africa/Lagos', 'DD Mon HH24:MI') from public.tasks t join public.goals g on g.id = t.goal_id
         where g.space_id = l.space_id and g.owner_id = l.user_id and g.month = '2026-12-01') as last_action_saved,
       (select count(*) from public.goals g where g.space_id = l.space_id and g.owner_id = l.user_id and g.month = '2027-01-01') as january_dropped,
       (select to_char(x.carried_at at time zone 'Africa/Lagos', 'DD Mon HH24:MI') from private.month_plans x
         where x.space_id = l.space_id and x.user_id = l.user_id and x.month = '2027-01-01') as carried_at,
       private.counts_on(l.space_id, l.user_id, '2027-01-01') as counts_on_the_1st,
       (select s.slug = 'wmt' from public.spaces s where s.id = l.space_id) as in_wmt,      -- the job looks at active Spaces only
       (select s.status from public.spaces s where s.id = l.space_id) as space_status,
       (select count(*) from public.goals g join public.spaces s on s.id = g.space_id and s.slug = 'wmt'
         where g.owner_id = l.user_id and g.month = '2027-01-01' and g.dropped_from is null) as january_goals_in_wmt
  from left_out l order by l.joined;
-- Did the job that carries them run, and did it fail for anyone?
select job, to_char(started_at at time zone 'Africa/Lagos', 'DD Mon HH24:MI') as started, ok, error_code
  from private.job_runs where job = 'wmt-queue-notifications' and started_at > now() - interval '75 minutes' order by started_at desc limit 12;
rollback;
