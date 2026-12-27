-- The coach: seven counts from before it was built, and an eighth: what it has spent (Muheez said yes on 26 Dec). Changes nothing: its helper is
-- temporary and everything is rolled back. Totals only: no names, emails, ids or
-- free text, and a number of people from 1 to 4 is shown as "under 5". Excused days are never counted or mentioned.
begin transaction isolation level repeatable read;
set local statement_timeout = '30s';
create function pg_temp.few(n bigint) returns text language sql immutable as $$ select case when n between 1 and 4 then 'under 5' else n::text end $$;
create temp view who as
  select m.user_id, m.space_id from public.memberships m join public.spaces s on s.id = m.space_id where s.slug = 'wmt' and m.status = 'active';
\echo '1. Active members, and those with a goal this month:'
select pg_temp.few(count(*)) as active_members,
       pg_temp.few(count(*) filter (where exists (select 1 from public.goals g where g.owner_id = w.user_id and g.space_id = w.space_id and g.month = date_trunc('month', now() at time zone 'Africa/Lagos')::date))) as with_a_goal
  from who w;
\echo '2. This month''s goals, and those that say why:'
select count(*) as goals, round(100.0 * count(*) filter (where btrim(coalesce(g.why, '')) <> '') / nullif(count(*), 0)) as percent_with_a_why
  from public.goals g join who w on w.user_id = g.owner_id and w.space_id = g.space_id
 where g.month = date_trunc('month', now() at time zone 'Africa/Lagos')::date;
\echo '3. Members who said what gets in their way when they joined:'
select pg_temp.few(count(*)) as members from who w join public.onboarding o on o.user_id = w.user_id where o.blockers is not null and o.blockers::text not in ('{}', '[]', '');
\echo '4. Members who saved a weekly review in the last four weeks, and a month review for November:'
select pg_temp.few((select count(distinct r.user_id) from public.weekly_reviews r join who w using (user_id, space_id) where r.saved_at > now() - interval '28 days')) as weekly,
       pg_temp.few((select count(distinct r.user_id) from public.month_reviews r join who w using (user_id, space_id) where r.month = '2026-11-01')) as november;
\echo '5. After a missed day, how often another one came within three days (last 60 days):'
select count(*) as missed_days,
       round(100.0 * count(*) filter (where exists (select 1 from public.day_results n where n.user_id = d.user_id and n.space_id = d.space_id and n.status = 'missed' and n.day > d.day and n.day <= d.day + 3)) / nullif(count(*), 0)) as percent_followed_by_another
  from public.day_results d join who w using (user_id, space_id)
 where d.status = 'missed' and d.day between current_date - 63 and current_date - 4;
\echo '6. Members with a buddy:'
select pg_temp.few(count(*)) as with_a_buddy from who w
 where exists (select 1 from public.buddy_pairs b where b.space_id = w.space_id and w.user_id in (b.member_a, b.member_b) and b.ended_on is null);
\echo '7. Actions each member has now, prayers left out:'
select percentile_cont(0.5) within group (order by n) as middle, percentile_cont(0.9) within group (order by n) as nine_in_ten_have_at_most
  from (select w.user_id, count(t.id) as n from who w left join public.tasks t on t.owner_id = w.user_id and t.space_id = w.space_id and t.builtin is null
          and t.effective_from <= current_date and (t.effective_to is null or t.effective_to >= current_date) group by 1) x;
\echo '8. What the coach has spent, in dollars, and what is left, to the nearest ten cents. One still running, or whose cost isn''t known, counts as the most it could be:'
select s.budget_period as pot_lasts, round(s.budget_micros / 1e6, 2) as pot, round(c.used / 1e6, 1) as used, round((s.budget_micros - c.used) / 1e6, 1) as "left",
       (select count(*) from private.coach_people) as people_on_the_list, s.max_members as places
  from private.coach_settings s,
       lateral (select coalesce(sum(coalesce(cost_micros, reserved_micros)), 0) as used from private.coach_calls
                 where s.budget_period = 'ever' or started_at >= date_trunc('month', now() at time zone 'UTC') at time zone 'UTC') c;
rollback;
